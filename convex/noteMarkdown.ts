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
const MAY_HOLD_CODE = /`|~~~|^(?: {4}|\t)/m;
const QUICK_FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm;
const QUICK_INLINE_CODE = /(`+)[^\n]*?\1/g;

export type ParseBudget = { remaining: number };

function blankCode(match: string): string {
  return match.replace(/[^\n]/g, " ");
}

export function maskMarkdown(markdown: string, budget?: ParseBudget): string {
  if (!MAY_HOLD_CODE.test(markdown)) return maskEscapes(markdown);
  if (budget && markdown.length > budget.remaining) {
    return maskEscapes(markdown.replace(QUICK_FENCE, blankCode).replace(QUICK_INLINE_CODE, blankCode));
  }
  if (budget) budget.remaining -= markdown.length;
  return maskWithSyntax(markdown, 0, codeParser.parse(markdown));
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
  return linkIndexIn(markdown, maskMarkdown(markdown, budget), source, tags);
}
