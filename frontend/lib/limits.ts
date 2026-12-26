// Separate from the PDF code so that showing a limit never downloads the PDF library.
// These protect the visitor's memory. They aren't plan limits: browser tools are free and unlimited.
export const LIMITS = {
  totalBytes: 200 * 1024 ** 2,
  mergeFiles: 50,
  images: 100,
  splitFiles: 500,
  imagePages: 200,
};
