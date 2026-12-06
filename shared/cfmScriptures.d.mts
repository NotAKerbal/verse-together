export type CanonBook = {
  volume: string;
  abbr: string;
  chapters: number;
  slug: string;
  canonicalVolume: string;
  name: string;
};

export type ExactReferenceResult =
  | null
  | { valid: false }
  | { valid: true; book: CanonBook; chapter: number; first?: number; last?: number };

export type NamedVersePassage = {
  reference: string;
  volume: string;
  book: string;
  chapter: number;
  first: number;
  last: number;
};

export type ScripturePassageLink = {
  href: string;
  last?: number;
};

export type ScripturePassageInput = {
  href: string;
  last?: number | string;
};

export function findBook(name: string): CanonBook | undefined;
export function findBookBySlug(slug: string): CanonBook | undefined;
export function findChurchBook(volume: string, abbr: string): CanonBook | undefined;
export function exactReference(text: string): ExactReferenceResult;
export function namedVersePassages(text: string): NamedVersePassage[];
export function scripturePassage(
  bookName: string,
  chapter: number | string,
  first?: number | string | null,
  last?: number | string | null
): ScripturePassageLink | null;
export function referencePassage(text: string): ScripturePassageLink | null;
export function matchLocalLead(
  text: string,
  chapter: number | string
): { text: string; chapter: string; first: string; last: string | undefined } | null;
export function escapeHtml(text: string): string;
export function passageAttributes(passage: ScripturePassageInput): string;
export function scriptureLink(passage: ScripturePassageInput, html: string): string;
export function linkifyText(text: string, contextBook?: string | null): string;
export function markPlainTokens(tokens: unknown[] | undefined, plain?: boolean): void;
export function renderTextToken(
  token: { type?: string; tokens?: unknown; escaped?: boolean; cfmPlain?: boolean; text?: string },
  contextBook?: string | null
): string | false;
