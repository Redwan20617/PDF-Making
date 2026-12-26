import { decodePDFRawStream, PDFName, PDFObjectParser, PDFRawStream, PDFString, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";

/**
 * Corrects two mistakes in how pdf-lib 2.11 reads locked files.
 *
 * 1. It decrypts every stream, but the PDF standard leaves cross-reference streams as they are, and sometimes the
 *    document's XMP metadata too. Decrypting those ruined them: unlocked files lost their title and still said they
 *    were encrypted.
 * 2. It doesn't escape decrypted text, so a single bracket or backslash in a title damaged the new file.
 *
 * Remove this once the tests about locked files from other apps pass without it.
 */
type Parser = {
  bytes: { offset(): number; moveTo(offset: number): void };
  cryptoFactory?: { algorithm: number; encryptMetadata: boolean; createCipherTransform(object: number, generation: number): { decryptBytes(bytes: Uint8Array): Uint8Array } };
  inside?: boolean;
  parseDictOrStream(this: Parser, ref?: PDFRef): PDFObject;
  parseString(this: Parser, ref?: PDFRef): PDFString;
};
const parser = PDFObjectParser.prototype as unknown as Parser;
const { parseDictOrStream, parseString } = parser;

const isReadableXmp = (stream: PDFRawStream) => {
  try {
    return new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode()).includes("xmpmeta");
  } catch {
    return false;
  }
};

parser.parseDictOrStream = function (ref) {
  if (!this.cryptoFactory || !ref || this.inside) return parseDictOrStream.call(this, ref);
  this.inside = true; // only whole objects can be left unencrypted, not the parts inside them
  try {
    const start = this.bytes.offset();
    const asItIs = parseDictOrStream.call(this); // without a reference, nothing is decrypted
    if (asItIs instanceof PDFRawStream) {
      const type = asItIs.dict.get(PDFName.of("Type"));
      const { algorithm, encryptMetadata } = this.cryptoFactory;
      if (type === PDFName.of("XRef")) return asItIs;
      if (type === PDFName.of("Metadata") && algorithm >= 4 && !encryptMetadata && isReadableXmp(asItIs)) return asItIs;
    }
    this.bytes.moveTo(start);
    return parseDictOrStream.call(this, ref);
  } finally {
    this.inside = false;
  }
};

parser.parseString = function (ref) {
  const text = parseString.call(this);
  if (!this.cryptoFactory || !ref) return text;
  const bytes = this.cryptoFactory.createCipherTransform(ref.objectNumber, ref.generationNumber).decryptBytes(text.asBytes());
  const plain = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  return PDFString.of(plain.replace(/[\\()]/g, "\\$&").replace(/\r/g, "\\r"));
};
