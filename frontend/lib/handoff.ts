// Carries files picked on one page to the tool page that opens next. Memory only: nothing is stored.
let pending: File[] = [];

export function handOff(files: File[]) {
  pending = files;
}

export function takeHandedOff() {
  const files = pending;
  pending = [];
  return files;
}
