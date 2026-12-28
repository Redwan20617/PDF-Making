// Small helpers to read the XML in Word files. Names are compared without their prefix, because files write those in more than one way.
export const kids = (one: Element | undefined | null, ...names: string[]) => [...(one?.children ?? [])].filter(({ localName }) => names.includes(localName));
export const kid = (one: Element | undefined | null, name: string) => kids(one, name)[0] as Element | undefined;
export const attrs = (one: Element | undefined | null) => Object.fromEntries([...(one?.attributes ?? [])].map(({ localName, value }) => [localName, value])) as Record<string, string>;
/** Text that can stand in HTML. */
export const safe = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** A place on the page: so far from something, or in line with it. */
export type Spot = { from: string; off?: number; align?: string };
