// Separate from the PDF code so that showing a limit never downloads the PDF library.
// These protect the visitor's memory. They aren't plan limits: browser tools are free and unlimited.
export const LIMITS = {
  totalBytes: 200 * 1024 ** 2,
  mergeFiles: 50,
  images: 100,
  splitFiles: 500,
  imagePages: 200,
  scanPages: 200,
  textBytes: 2 * 1024 ** 2,
  webBytes: 50 * 1024 ** 2,
};

// Tools that run on our server. The server decides; these only save a visitor a wasted upload. Keep them the same as
// MAX_MB, KEEP_MINUTES and CONVERT_PAGES in backend/app/settings.py.
export const SERVER = { uploadBytes: 100 * 1024 ** 2, keepMinutes: 30, officeFiles: 20, convertPages: 200 };
