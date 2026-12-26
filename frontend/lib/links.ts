/** The full address for what someone typed, or nothing when it can't be one. */
export function addressOf(typed: string): string | undefined {
  const text = typed.trim();
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(text)) return `mailto:${encodeURI(text)}`;
  const known = /^(https?:\/\/|mailto:|tel:)./i.test(text);
  if (!known && /^[a-z][a-z\d+-]*:(?!\d)/i.test(text)) return undefined; // scripts, files on the device, and the like
  const whole = known ? text : `https://${text}`;
  if (!URL.canParse(whole)) return undefined;
  const url = new URL(whole);
  return known || url.hostname.includes(".") ? url.href : undefined;
}

/** An address as people write it, with Bangla letters instead of codes. */
export function readable(url: string) {
  try {
    const text = decodeURI(url);
    return new URL(text).href === url ? text : url; // some codes mean something else once they're written out
  } catch {
    return url;
  }
}
