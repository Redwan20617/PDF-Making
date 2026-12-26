export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${Number((bytes / 1024 ** 2).toFixed(1))} MB`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Report.pdf" becomes "Report". */
export const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, "") || fileName;
