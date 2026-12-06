"use client";

import { createContext } from "react";
import { autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { Extension, Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { MAX_LINK_LENGTH, maskMarkdown, wikiLinkMatches } from "../../../shared/noteLinks";

export type WikiLinkHandlers = {
  titles: () => { label: string; target: string; detail?: string }[];
  open: (title: string) => void;
};

export const WikiLinkContext = createContext<WikiLinkHandlers | null>(null);

const HASHTAG = /(^|[\s(,;])(#[\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const OPEN_TITLE = "Ctrl-click or ⌘-click to open";
const MAX_COMPLETIONS = 30;
const hiddenBracket = Decoration.replace({});
const tagMark = Decoration.mark({ class: "cm-md-tag" });

type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

function inCode(view: EditorView, pos: number): boolean {
  for (let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, 1); node; node = node.parent) {
    if (/Code/.test(node.name)) return true;
  }
  return false;
}

function withoutCodeRanges(view: EditorView, from: number, to: number, text: string): string {
  const characters = text.split("");
  syntaxTree(view.state).iterate({
    from,
    to,
    enter: (node) => {
      if (!/Code/.test(node.name)) return;
      for (let position = Math.max(node.from, from); position < Math.min(node.to, to); position++) {
        if (characters[position - from] !== "\n") characters[position - from] = " ";
      }
      return false;
    },
  });
  return characters.join("");
}

function activeLines(view: EditorView): Set<number> {
  const lines = new Set<number>();
  if (!view.hasFocus) return lines;
  const { doc } = view.state;
  for (const range of view.state.selection.ranges) {
    for (let line = doc.lineAt(range.from).number, last = doc.lineAt(range.to).number; line <= last; line++) lines.add(line);
  }
  return lines;
}

function buildDecorations(view: EditorView): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const active = activeLines(view);
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    const text = doc.sliceString(from, to);
    const masked = maskMarkdown(withoutCodeRanges(view, from, to, text), { code: false });
    for (const link of wikiLinkMatches(masked, text)) {
      const start = from + link.start;
      const end = from + link.end;
      if (inCode(view, start)) continue;
      if (link.target.length > MAX_LINK_LENGTH) continue;
      const targetEnd = from + link.targetEnd;
      const lineActive = active.has(doc.lineAt(start).number);
      const shownStart = !lineActive && link.hasAlias ? targetEnd + 1 : start + 2;
      const shownEnd = link.hasAlias && !lineActive ? end - 2 : targetEnd;
      if (!lineActive) decorations.push(hiddenBracket.range(start, shownStart));
      decorations.push(
        Decoration.mark({ class: "cm-md-link cm-md-wiki", attributes: { "data-wiki": link.target, title: OPEN_TITLE } }).range(shownStart, shownEnd)
      );
      if (!lineActive) decorations.push(hiddenBracket.range(shownEnd, end));
    }
    for (const match of masked.matchAll(HASHTAG)) {
      const start = from + (match.index ?? 0) + match[1].length;
      if (inCode(view, start)) continue;
      decorations.push(tagMark.range(start, start + match[2].length));
    }
  }
  return Decoration.set(decorations, true);
}

const wikiDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.focusChanged || update.viewportChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
);

const wikiTheme = EditorView.theme({
  ".cm-md-wiki": { color: "var(--accent-rubric)", textDecorationColor: "var(--accent-rubric-line)" },
  ".cm-md-tag": { color: "var(--accent-rubric)" },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    border: "1px solid var(--surface-border)",
    backgroundColor: "var(--surface-card-strong)",
    borderRadius: "0.6rem",
    boxShadow: "var(--surface-shadow-lift)",
    fontFamily: "var(--font-sans, inherit)",
    fontSize: "0.875rem",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul > li": { padding: "0.35rem 0.75rem" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--surface-button-hover)",
    color: "var(--ink)",
  },
});

export function wikiLinkExtensions(handlers: () => WikiLinkHandlers | null): Extension[] {
  const complete = (context: CompletionContext): CompletionResult | null => {
    const current = handlers();
    if (!current) return null;
    const before = context.matchBefore(/\[\[[^\[\]\n|]*$/);
    if (!before) return null;
    const typed = before.text.slice(2).toLocaleLowerCase();
    const line = context.state.doc.lineAt(context.pos);
    const rest = context.state.sliceDoc(context.pos, line.to);
    const targetTail = /^[^\[\]|]*/.exec(rest)?.[0] ?? "";
    const boundary = rest.slice(targetTail.length);
    const insideLink = /^(?:\]\]|\|[^\[\]\n]*\]\])/.test(boundary);
    const to = insideLink ? context.pos + targetTail.length : context.pos;
    const closing = insideLink ? "" : "]]";
    const seen = new Set<string>();
    const starts = (entry: { label: string; target: string }) =>
      entry.label.toLocaleLowerCase().startsWith(typed) || entry.target.toLocaleLowerCase().startsWith(typed);
    const options = current
      .titles()
      .filter((entry) => {
        const key = entry.target.toLocaleLowerCase();
        const matches = entry.label.toLocaleLowerCase().includes(typed) || key.includes(typed);
        if (seen.has(key) || !matches) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => Number(!starts(a)) - Number(!starts(b)) || a.label.localeCompare(b.label))
      .slice(0, MAX_COMPLETIONS)
      .map((entry) => ({ label: entry.label, detail: entry.detail, apply: `${entry.target}${closing}`, type: "text" }));
    if (!options.length) return null;
    return { from: before.from + 2, to, options, filter: false };
  };
  return [
    wikiDecorations,
    wikiTheme,
    autocompletion({ override: [complete], icons: false }),
    EditorView.domEventHandlers({
      mousedown(event) {
        if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false;
        const link = event.target instanceof Element ? event.target.closest("[data-wiki]") : null;
        const title = link?.getAttribute("data-wiki");
        const current = handlers();
        if (!title || !current) return false;
        event.preventDefault();
        current.open(title);
        return true;
      },
    }),
  ];
}
