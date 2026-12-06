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

const codeParser = parser.configure({ remove: ["Link", "Image", "LinkEnd", "Emphasis"] });
const MAY_HOLD_CODE = /`|~~~|\t|^[> \-*+.)\d]*? {4}/m;
const LINK_TAIL =
  /(?<!\\)\[[^[\]\n]*\]\(\s*(?:<(?:[^<>\n\\]|\\.)*>|(?:[^\s()<>\\]|\\.)*(?:\((?:[^\s()\\]|\\.)*\)(?:[^\s()<>\\]|\\.)*)*)(?:\s+(?:"(?:[^"\n\\]|\\.)*"|'(?:[^'\n\\]|\\.)*'|\((?:[^()\n\\]|\\.)*\)))?\s*\)/g;
const NO_INDEX: NoteLinkIndex = { verses: [], links: [], tags: [] };

export type ParseBudget = { remaining: number };

function withoutBackticksAfter(match: string, marker: string): string {
  const cut = match.indexOf(marker) + marker.length;
  return match.slice(0, cut) + match.slice(cut).replace(/`/g, " ");
}

function linkSafe(markdown: string): string {
  return markdown.replace(LINK_TAIL, (match) => withoutBackticksAfter(match, "]("));
}

function needsParse(markdown: string): boolean {
  return MAY_HOLD_CODE.test(markdown);
}

export function maskMarkdown(markdown: string): string {
  if (!needsParse(markdown)) return maskEscapes(markdown);
  return maskWithSyntax(markdown, 0, codeParser.parse(linkSafe(markdown)));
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
    if (markdown.length > budget.remaining) return NO_INDEX;
    budget.remaining -= markdown.length;
  }
  return linkIndexIn(markdown, maskMarkdown(markdown), source, tags);
}
