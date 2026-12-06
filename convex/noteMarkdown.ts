import { parser } from "@lezer/markdown";
import {
  hashtagsIn,
  linkIndexIn,
  maskEscapes,
  maskWithSyntax,
  verseRefsIn,
  wikiLinksIn,
  type NoteLinkIndex,
  type NoteVerseRef,
  type ScriptureSource,
} from "../shared/noteLinks";

const linkParser = parser.configure({ remove: ["HardBreak"] });
const codeParser = parser.configure({ remove: ["Link", "Image", "LinkEnd", "Emphasis", "HardBreak"] });
const MAY_HOLD_CODE = /`|~~~|\t|^[> \-*+.)\d]*? {4}/m;
const FULL_PARSE_LIMIT = 8_000;
const FULL_PARSE_COST = 25;

export type ParseBudget = { remaining: number };

function needsParse(markdown: string): boolean {
  return MAY_HOLD_CODE.test(markdown);
}

function linksCanHoldBackticks(markdown: string): boolean {
  return markdown.length <= FULL_PARSE_LIMIT && markdown.includes("](") && markdown.includes("`");
}

function parseCost(markdown: string): number {
  return linksCanHoldBackticks(markdown) ? markdown.length * FULL_PARSE_COST : markdown.length;
}

export function maskMarkdown(markdown: string): string {
  if (!needsParse(markdown)) return maskEscapes(markdown);
  return maskWithSyntax(markdown, 0, (linksCanHoldBackticks(markdown) ? linkParser : codeParser).parse(markdown));
}

export function noteWikiLinks(markdown: string): string[] {
  return wikiLinksIn(markdown, maskMarkdown(markdown));
}

export function noteHashtags(markdown: string): string[] {
  return hashtagsIn(maskMarkdown(markdown));
}

export function noteVerseRefs(markdown: string, source?: ScriptureSource | null): NoteVerseRef[] {
  return verseRefsIn(markdown, maskMarkdown(markdown), source);
}

export function noteLinkIndex(
  markdown: string,
  source?: ScriptureSource | null,
  tags: readonly string[] = [],
  budget?: ParseBudget
): NoteLinkIndex {
  if (budget && needsParse(markdown)) {
    const cost = parseCost(markdown);
    if (cost > budget.remaining) return linkIndexIn("", "", source, tags);
    budget.remaining -= cost;
  }
  return linkIndexIn(markdown, maskMarkdown(markdown), source, tags);
}
