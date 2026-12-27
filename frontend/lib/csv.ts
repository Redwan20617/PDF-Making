/** Rows as a CSV file that Excel opens with the right letters. A cell that Excel would run as a formula gets a mark in front, because the words come from someone's document. */
export function toCsv(rows: string[][]) {
  const cell = (text: string) => {
    const safe = /^[=@\t\r]|^[+-](?![\d.,০-৯\s]*%?$)/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return new Blob([`\ufeff${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`], { type: "text/csv" });
}
