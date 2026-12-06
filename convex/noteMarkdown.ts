import { parser } from "@lezer/markdown";
import {
  hashtagsIn,
  linkIndexIn,
  maskEscapes,
  maskWithSyntax,
  type MarkdownSyntax,
  verseRefsIn,
  wikiLinksIn,
  type NoteLinkIndex,
  type NoteVerseRef,
  type ScriptureSource,
} from "../shared/noteLinks";

const linkParser = parser.configure({ remove: ["HardBreak"] });
const codeParser = parser.configure({ remove: ["Link", "Image", "LinkEnd", "Emphasis", "HardBreak"] });
const MAY_HOLD_CODE = /`|~~~|\t|^[> \-*+.)\d]*? {4}/m;
const INLINE_BLOCK = /^(?:Paragraph|ATXHeading\d|SetextHeading\d)$/;
const LINK_BLOCK_LIMIT = 8_000;
const LINK_PARSE_COST = 25;

export type ParseBudget = { notes: number; paragraphs: number };
type InlineElement = { type: number; from: number; to: number; children?: InlineElement[] };

function needsParse(markdown: string): boolean {
  return MAY_HOLD_CODE.test(markdown);
}

type LinkBlock = { from: number; to: number; text: string };

function blockText(markdown: string, tree: MarkdownSyntax, from: number, to: number): string {
  const characters = markdown.slice(from, to).split("");
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "QuoteMark" || node.from < from || node.to > to) return;
      for (let position = node.from; position < node.to; position++) characters[position - from] = " ";
    },
  });
  return characters.join("");
}

function linkBlocks(markdown: string, tree: MarkdownSyntax): LinkBlock[] {
  const blocks: { from: number; to: number }[] = [];
  tree.iterate({
    enter: (node) => {
      if (!INLINE_BLOCK.test(node.name)) return;
      const text = markdown.slice(node.from, node.to);
      if (text.length <= LINK_BLOCK_LIMIT && text.includes("](") && text.includes("`")) blocks.push({ from: node.from, to: node.to });
      return false;
    },
  });
  return blocks.map((block) => ({ ...block, text: blockText(markdown, tree, block.from, block.to) }));
}

function blankCode(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function inlineMask(original: string, readable: string): string {
  const parts: string[] = [];
  let kept = 0;
  const visit = (elements: InlineElement[]) => {
    for (const element of elements) {
      if (/Code/.test(linkParser.nodeSet.types[element.type].name)) {
        parts.push(original.slice(kept, element.from), blankCode(original.slice(element.from, element.to)));
        kept = element.to;
      } else if (element.children) {
        visit(element.children);
      }
    }
  };
  visit(linkParser.parseInline(readable, 0) as unknown as InlineElement[]);
  parts.push(original.slice(kept));
  return maskEscapes(parts.join(""));
}

export function maskMarkdown(markdown: string, budget?: ParseBudget): string {
  if (!needsParse(markdown)) return maskEscapes(markdown);
  const tree = codeParser.parse(markdown);
  const masked = maskWithSyntax(markdown, 0, tree);
  if (!markdown.includes("](")) return masked;
  const parts: string[] = [];
  let kept = 0;
  for (const block of linkBlocks(markdown, tree)) {
    const cost = (block.to - block.from) * LINK_PARSE_COST;
    if (budget && cost > budget.paragraphs) continue;
    if (budget) budget.paragraphs -= cost;
    parts.push(masked.slice(kept, block.from), inlineMask(markdown.slice(block.from, block.to), block.text));
    kept = block.to;
  }
  parts.push(masked.slice(kept));
  return parts.join("");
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
    if (markdown.length > budget.notes) return linkIndexIn("", "", source, tags);
    budget.notes -= markdown.length;
  }
  return linkIndexIn(markdown, maskMarkdown(markdown, budget), source, tags);
}
