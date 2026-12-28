// The Bangla site is the same code, built a second time. This loader swaps each text for its Bangla one from bangla/*.json.
// `node scripts/bangla.cjs` lists the texts that have none yet. See docs/TECHNICAL_ARCHITECTURE.md.
const { readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const read = (name) => JSON.parse(readFileSync(path.join(ROOT, "bangla", name), "utf8"));
/** Texts that need another Bangla word in one file ("file.tsx": { "Open": "খোলা" }), texts that stay as they are, and those of lib/bangla.ts. */
const SPECIAL = ["only-in.json", "same.json", "while-running.json"];

function load() {
  const names = readdirSync(path.join(ROOT, "bangla")).filter((name) => name.endsWith(".json"));
  const words = Object.assign({}, ...names.filter((name) => !SPECIAL.includes(name)).map(read));
  return { words, onlyIn: read("only-in.json"), same: new Set(read("same.json")), running: read("while-running.json"), files: names.map((name) => path.join(ROOT, "bangla", name)) };
}

// Attributes and places whose texts are for the browser or for our code, not for people.
const FOR_CODE = /^(className|panelClassName|href|id|type|role|viewBox|d|fill|stroke|key|name|accept|src|rel|target|variant|size|tone|lang|htmlFor|inputMode|autoComplete|align|method|httpEquiv|style|data-.*|aria-(live|labelledby|describedby|controls|haspopup|current|orientation))$/;
const COMPARED = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.InKeyword]);
const CALLS_FOR_CODE = /^(kids?|within|around|table|import|require|fetch|name|key|new URL|.*\.(getElementById|querySelector|querySelectorAll|closest|matches|addEventListener|removeEventListener|getContext|createElement|createObjectURL|getItem|setItem|removeItem|startsWith|endsWith|includes|indexOf|split|of|has|get|lookup|lookupMaybe|setProperty|getPropertyValue|dispatchEvent|postMessage))$/;

/** File names, addresses, markup, commands of a PDF and class names. They're left alone, and not listed. */
const LIKE_CODE = /^(\{\d+\})?[-\w]*\.\w+$|^\s*(\{\d+\}\s*)*[<\/^\\]|^[a-z]+:|\bre f\n?$|(^|\s)-?[a-z]+(-[a-z0-9]+|:[a-z-]+)*-(\d|\[|[a-z]+-\d)/;
/** In lib/pdf, words such as "Title" are also names in a PDF. So there a single word is for people only if only-in.json has it. */
const isPdfName = (file, text) => file.startsWith("lib/pdf/") && !/\s/.test(text);

const hasWords = (text) => /\p{L}{2}/u.test(text.replace(/\{\d+\}/g, ""));
/** As JSX does it: line breaks and the spaces around them don't count. */
const jsxText = (raw) => raw.replace(/^\s*\n\s*|\s*\n\s*$/g, "").replace(/\s*\n\s*/g, " ");

function visit(source, file, found, lookUp) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const line = (node) => tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const bangla = (text, node) => {
    if (hasWords(text)) found?.(text, line(node), node);
    return lookUp?.(text, node);
  };
  /** Numbers get Bangla digits wherever people see them. */
  const counted = (code) => (lookUp ? `banglaDigits(${code})` : code);
  /** Bangla with {0}, {1} … replaced by the code that belongs there. */
  const fill = (text, codes, plain) => text.split(/(\{\d+\})/).map((part) => (/^\{\d+\}$/.test(part) ? codes[Number(part.slice(1, -1))] : plain(part))).join("");
  const inside = (node, from = node.getFullStart(), to = node.getEnd()) => {
    let code = "", at = from;
    ts.forEachChild(node, (child) => {
      code += source.slice(at, child.getFullStart()) + render(child);
      at = child.getEnd();
    });
    return code + source.slice(at, to);
  };
  const lead = (node) => source.slice(node.getFullStart(), node.getStart());

  function render(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return node.getFullText();
    if (ts.isJsxAttribute(node)) {
      const shown = node.name.getText() === "name" && /^name=(["{`]*)\p{Lu}/u.test(node.getText()); // the name of a button, not of an input
      if (FOR_CODE.test(node.name.getText()) && !shown) return node.getFullText();
      if (node.initializer && ts.isStringLiteral(node.initializer)) {
        const text = bangla(node.initializer.text, node);
        return text === undefined ? node.getFullText() : `${lead(node)}${node.name.getText()}={${JSON.stringify(text)}}`;
      }
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const parts = node.children.filter((child) => !(ts.isJsxExpression(child) && !child.expression)); // comments
      const words = parts.some((child) => ts.isJsxText(child) && hasWords(child.text));
      const codes = [];
      let key = "";
      if (words) {
        for (const child of parts) {
          if (ts.isJsxText(child)) key += jsxText(child.text);
          else if (ts.isJsxExpression(child) && ts.isStringLiteral(child.expression)) key += child.expression.text;
          else key += `{${codes.push(child) - 1}}`;
        }
        const text = bangla(key.replace(/\s+/g, " ").trim(), node);
        if (text !== undefined) {
          const body = fill(text, codes.map((child) => render(child).trim()), (part) => (part ? `{${JSON.stringify(part)}}` : ""));
          const space = (yes) => (yes ? '{" "}' : "");
          const [open, close] = ts.isJsxElement(node) ? [node.openingElement, node.closingElement] : [node.openingFragment, node.closingFragment];
          return render(open) + space(/^\s/.test(key)) + body + space(/\s$/.test(key)) + close.getFullText();
        }
      }
    }
    if (ts.isJsxExpression(node) && node.expression && !node.dotDotDotToken && !ts.isJsxAttribute(node.parent)) return `${lead(node)}{${counted(render(node.expression))}}`;
    if (ts.isTemplateExpression(node)) {
      const codes = node.templateSpans.map((span) => span.expression);
      const text = bangla(node.head.text + node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join(""), node);
      if (text !== undefined) return `${lead(node)}\`${fill(text, codes.map((code) => `\${${counted(render(code))}}`), (part) => part.replace(/[\\`]|\$\{/g, "\\$&"))}\``;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const up = node.parent;
      const forCode =
        ((ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up) || ts.isPropertyDeclaration(up)) && up.name === node && !/ /.test(node.text)) ||
        (ts.isPropertyAssignment(up) && FOR_CODE.test(up.name.getText()) && !/^name$/.test(up.name.getText())) ||
        (ts.isBinaryExpression(up) && COMPARED.has(up.operatorToken.kind)) ||
        (ts.isElementAccessExpression(up) && up.argumentExpression === node) ||
        (ts.isCallExpression(up) && up.expression.getText() === "plural" && up.arguments[1] === node) || // looked up in lib/bangla.ts
        ts.isCaseClause(up) ||
        ts.isExpressionStatement(up) ||
        ((ts.isCallExpression(up) || ts.isNewExpression(up)) && CALLS_FOR_CODE.test((ts.isNewExpression(up) ? "new " : "") + up.expression.getText()));
      const text = forCode ? undefined : bangla(node.text, node);
      return text === undefined ? node.getFullText() : lead(node) + JSON.stringify(text);
    }
    return node.getChildCount() ? inside(node) : node.getFullText();
  }
  return inside(tree, 0, source.length) + (lookUp ? DIGITS : "");
}
const DIGITS = `
function banglaDigits(value) { return typeof value === "number" ? value.toLocaleString("bn-BD", { useGrouping: false }) : value; }
`;

module.exports = function (source) {
  const { words, onlyIn, files } = load();
  for (const file of files) this.addDependency(file);
  const name = path.relative(ROOT, this.resourcePath);
  const here = onlyIn[name] ?? {};
  return visit(source, name, undefined, (text, node) => (Object.hasOwn(here, text) ? here[text] : Object.hasOwn(words, text) && !(ts.isStringLiteralLike(node) && isPdfName(name, text)) ? words[text] : undefined));
};

/** Every text in the site's code, or what a pattern finds there: where it stands, and whether it looks like something people read. */
module.exports.texts = function (pattern) {
  const list = [];
  const walk = (folder) => {
    for (const entry of readdirSync(path.join(ROOT, folder), { withFileTypes: true })) {
      const name = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(name);
      else if (!/\.tsx?$/.test(name)) continue;
      else if (pattern) for (const { 1: text } of readFileSync(path.join(ROOT, name), "utf8").matchAll(pattern)) list.push({ file: name, line: 0, text });
      else visit(readFileSync(path.join(ROOT, name), "utf8"), name, (text, line, node) => list.push({ file: name, line, text, code: LIKE_CODE.test(text) || (ts.isStringLiteralLike(node) && (!/^[\p{Lu}“]|\s/u.test(text) || isPdfName(name, text))) }), undefined);
    }
  };
  ["app", "components", "lib"].forEach(walk);
  return list;
};

if (require.main === module) {
  const { words, onlyIn, same, running } = load();
  const missing = module.exports.texts().filter(({ file, text, code }) => !code && /[a-z]/i.test(text) && !same.has(text) && !Object.hasOwn(words, text) && !Object.hasOwn(onlyIn[file] ?? {}, text));
  // Words that plural() counts are looked up while the site runs.
  const counted = module.exports.texts(/plural\([^\n]*?, "([a-z ]+)"\)/g).filter(({ text }) => !Object.hasOwn(running, text));
  const once = [...new Map([...missing, ...counted].map((one) => [one.text, one])).values()];
  if (process.argv[2] === "--json") console.log(JSON.stringify(once));
  else for (const { file, line, text } of once) console.log(`${file}:${line}\t${text}`);
  process.exitCode = once.length ? 1 : 0;
}
