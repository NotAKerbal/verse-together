import { parser } from "@lezer/markdown";
import {
  hashtagsIn,
  linkIndexIn,
  maskWithSyntax,
  verseRefsIn,
  wikiLinksIn,
  type NoteLinkIndex,
  type NoteVerseRef,
  type ScriptureSource,
} from "../shared/noteLinks";

export function maskMarkdown(markdown: string): string {
  return maskWithSyntax(markdown, 0, parser.parse(markdown));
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

export function noteLinkIndex(markdown: string, source?: ScriptureSource | null, tags: readonly string[] = []): NoteLinkIndex {
  return linkIndexIn(markdown, maskMarkdown(markdown), source, tags);
}
