export const ANNOTATION_BODY_MAX = 1200;

export function normalizeAnnotationBody(body: string): string {
  return body.trim().replace(/\s+/g, " ");
}

export function annotationProblem(
  body: string,
  highlightColor: string | null | undefined,
  underline: boolean | null | undefined = false,
  textMarks: readonly VerseTextMark[] = []
): string | null {
  const colorProblem = markColorsProblem(highlightColor);
  if (colorProblem) return colorProblem;
  const normalized = normalizeAnnotationBody(body);
  if (normalized.length > ANNOTATION_BODY_MAX) return "Annotation text is too long";
  if (!normalized && !highlightColor && underline !== true && !textMarks.length) return "Add a note, a highlight, or an underline";
  return null;
}

export const MARK_COLORS = ["red", "yellow", "blue", "green", "pink", "purple"] as const;
export type MarkColor = (typeof MARK_COLORS)[number] | `#${string}`;
export type VerseHighlightColor = MarkColor;

export const DEFAULT_UNDERLINE_COLOR: MarkColor = "red";

export function isMarkColor(value: unknown): value is MarkColor {
  return typeof value === "string" && ((MARK_COLORS as readonly string[]).includes(value) || /^#[0-9a-f]{6}$/.test(value));
}

export function markColorsProblem(...colors: unknown[]): string | null {
  return colors.some((color) => color != null && !isMarkColor(color)) ? "Invalid mark color" : null;
}

export const VERSE_MARKS_MAX_VERSES = 200;

export type VerseMarksPatch = {
  highlightColor?: MarkColor | null;
  underline?: boolean;
  underlineColor?: MarkColor;
  ranges?: VerseTextRange[];
};

export function underlineProblem(patch: Pick<VerseMarksPatch, "underline" | "underlineColor">): string | null {
  const problem = markColorsProblem(patch.underlineColor);
  if (problem) return problem;
  if (patch.underline === false && patch.underlineColor !== undefined) return "An underline that is off has no color";
  return null;
}

export function verseMarksProblem(verses: readonly number[], patch: VerseMarksPatch): string | null {
  const colors = markColorsProblem(patch.highlightColor, patch.underlineColor);
  if (colors) return colors;
  if (patch.highlightColor === undefined && patch.underline === undefined && patch.underlineColor === undefined) {
    return "Choose a highlight or an underline";
  }
  const underline = underlineProblem(patch);
  if (underline) return underline;
  if (verses.length === 0) return "Select a verse to mark";
  if (verses.length > VERSE_MARKS_MAX_VERSES) return "Select fewer verses to mark";
  if (!verses.every((verse) => Number.isInteger(verse) && verse >= 1 && verse <= 1000)) return "Unknown verse";
  if (patch.ranges !== undefined) {
    if (patch.ranges.length !== verses.length || new Set(patch.ranges.map((r) => r.verse)).size !== verses.length) return "Invalid text selection";
    for (const range of patch.ranges) {
      if (
        !verses.includes(range.verse) ||
        !Number.isInteger(range.start) ||
        !Number.isInteger(range.end) ||
        range.start < 0 ||
        range.end > range.text.length ||
        range.start >= range.end ||
        range.text.length > VERSE_TEXT_MAX ||
        !range.text.slice(range.start, range.end).trim()
      ) {
        return "Invalid text selection";
      }
    }
  }
  return null;
}

export function savedUnderlineColor(
  existing: { underline?: boolean | null; underlineColor?: MarkColor | null } | null | undefined
): MarkColor | null {
  if (existing?.underline !== true) return null;
  return existing.underlineColor ?? DEFAULT_UNDERLINE_COLOR;
}

export function nextUnderlineColor(
  existing: { underline?: boolean | null; underlineColor?: MarkColor | null } | null | undefined,
  patch: Pick<VerseMarksPatch, "underline" | "underlineColor">
): MarkColor | null {
  if (patch.underline === false) return null;
  if (patch.underlineColor !== undefined) return patch.underlineColor;
  const saved = savedUnderlineColor(existing);
  if (patch.underline === true) return saved ?? DEFAULT_UNDERLINE_COLOR;
  return saved;
}

export function applyVerseMarks(
  existing: {
    body: string;
    highlightColor?: MarkColor | null;
    underline?: boolean | null;
    underlineColor?: MarkColor | null;
    textMarks?: VerseTextMark[];
  } | null,
  patch: VerseMarksPatch,
  range?: VerseTextRange
): { highlightColor: MarkColor | undefined; underline: boolean; underlineColor: MarkColor | undefined; keep: boolean; textMarks?: VerseTextMark[] } {
  if (range) return applyTextMarks(existing, patch, range);
  const highlightColor =
    patch.highlightColor === undefined ? existing?.highlightColor ?? undefined : patch.highlightColor ?? undefined;
  const underlineColor = nextUnderlineColor(existing, patch) ?? undefined;
  const underline = underlineColor !== undefined;
  const textMarks = existing?.textMarks?.filter((mark) =>
    mark.kind === "highlight" ? patch.highlightColor === undefined : patch.underline === undefined && patch.underlineColor === undefined
  );
  const keep = !!normalizeAnnotationBody(existing?.body ?? "") || !!highlightColor || underline || !!textMarks?.length;
  return { highlightColor, underline, underlineColor, keep, ...(existing?.textMarks ? { textMarks } : {}) };
}

export type VerseTextRange = { verse: number; start: number; end: number; text: string };
export type VerseTextMark = { start: number; end: number; text: string; kind: "highlight" | "underline"; color: MarkColor };
export const VERSE_TEXT_MAX = 20_000;
export const VERSE_TEXT_MARKS_MAX = 1000;

export function textMarksProblem(marks: readonly VerseTextMark[]): string | null {
  if (marks.length > VERSE_TEXT_MARKS_MAX) return "Too many marks on this verse";
  return marks.some(
    (m) =>
      !Number.isInteger(m.start) ||
      !Number.isInteger(m.end) ||
      m.start < 0 ||
      m.end > VERSE_TEXT_MAX ||
      m.end <= m.start ||
      m.end - m.start !== m.text.length ||
      !m.text.trim() ||
      !isMarkColor(m.color) ||
      (m.kind !== "highlight" && m.kind !== "underline")
  )
    ? "Invalid text mark"
    : null;
}

export function matchingTextMarks(marks: readonly VerseTextMark[] | undefined, text: string): VerseTextMark[] {
  return (marks ?? []).filter((m) => m.start >= 0 && m.end <= text.length && text.slice(m.start, m.end) === m.text);
}

function cutMark(mark: VerseTextMark, start: number, end: number): VerseTextMark[] {
  const out: VerseTextMark[] = [];
  if (mark.start < start) out.push({ ...mark, end: start, text: mark.text.slice(0, start - mark.start) });
  if (mark.end > end) out.push({ ...mark, start: end, text: mark.text.slice(end - mark.start) });
  return out.filter((m) => m.text.trim());
}

function applyTextMarks(
  existing: Parameters<typeof applyVerseMarks>[0],
  patch: VerseMarksPatch,
  range: VerseTextRange
): ReturnType<typeof applyVerseMarks> {
  let marks = [...(existing?.textMarks ?? [])];
  let highlightColor = existing?.highlightColor ?? undefined;
  let underlineColor = savedUnderlineColor(existing) ?? undefined;
  for (const kind of ["highlight", "underline"] as const) {
    const changes =
      kind === "highlight" ? patch.highlightColor !== undefined : patch.underline !== undefined || patch.underlineColor !== undefined;
    if (!changes) continue;
    const base = kind === "highlight" ? highlightColor : underlineColor;
    if (base) marks.unshift({ start: 0, end: range.text.length, text: range.text, kind, color: base });
    if (kind === "highlight") highlightColor = undefined;
    else underlineColor = undefined;
    marks = marks.flatMap((mark) =>
      mark.kind === kind && mark.end > range.start && mark.start < range.end && range.text.slice(mark.start, mark.end) === mark.text
        ? cutMark(mark, range.start, range.end)
        : [mark]
    );
    const color =
      kind === "highlight"
        ? patch.highlightColor
        : patch.underline === false
          ? null
          : patch.underlineColor ?? base ?? DEFAULT_UNDERLINE_COLOR;
    if (color) marks.push({ start: range.start, end: range.end, text: range.text.slice(range.start, range.end), kind, color });
  }
  marks.sort((a, b) => a.kind.localeCompare(b.kind) || a.start - b.start);
  const textMarks: VerseTextMark[] = [];
  for (const mark of marks) {
    const last = textMarks[textMarks.length - 1];
    if (
      last &&
      last.kind === mark.kind &&
      last.color === mark.color &&
      last.end === mark.start &&
      range.text.slice(last.start, last.end) === last.text &&
      range.text.slice(mark.start, mark.end) === mark.text
    ) {
      last.end = mark.end;
      last.text += mark.text;
    } else textMarks.push({ ...mark });
  }
  const problem = textMarksProblem(textMarks);
  if (problem) throw new Error(problem);
  return {
    highlightColor,
    underline: !!underlineColor,
    underlineColor,
    textMarks,
    keep: !!normalizeAnnotationBody(existing?.body ?? "") || !!highlightColor || !!underlineColor || !!textMarks.length,
  };
}

export function mergeTextMarks(existing: readonly VerseTextMark[], incoming: readonly VerseTextMark[]): VerseTextMark[] {
  const out = [...existing];
  for (const mark of incoming) {
    let parts = [mark];
    for (const saved of out.filter((m) => m.kind === mark.kind)) {
      parts = parts.flatMap((part) => (saved.end > part.start && saved.start < part.end ? cutMark(part, saved.start, saved.end) : [part]));
    }
    out.push(...parts);
  }
  return out;
}

export const MARK_KINDS = ["highlight", "underline"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export type MarkPreset = { kind: MarkKind; color: MarkColor; name?: string };

export const MARK_PRESETS_MAX = MARK_KINDS.length * MARK_COLORS.length;
export const MARK_PRESET_NAME_MAX = 40;

export const DEFAULT_MARK_PRESETS: readonly MarkPreset[] = [
  { kind: "highlight", color: "yellow" },
  { kind: "highlight", color: "blue" },
  { kind: "highlight", color: "green" },
  { kind: "highlight", color: "pink" },
  { kind: "highlight", color: "purple" },
  { kind: "underline", color: "red" },
];

export function markPresetKey(preset: Pick<MarkPreset, "kind" | "color">): string {
  return `${preset.kind}:${preset.color}`;
}

export function sameMarkPreset(a: Pick<MarkPreset, "kind" | "color">, b: Pick<MarkPreset, "kind" | "color">): boolean {
  return a.kind === b.kind && a.color === b.color;
}

export function sameNamedMarkPreset(a: MarkPreset, b: MarkPreset): boolean {
  return sameMarkPreset(a, b) && (a.name || undefined) === (b.name || undefined);
}

export function normalizeMarkPresetName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  return name || undefined;
}

export function markPresetsProblem(presets: readonly MarkPreset[]): string | null {
  if (presets.some((preset) => !isMarkPreset(preset))) return "Invalid mark color or style";
  if (presets.length > MARK_PRESETS_MAX) return `Choose up to ${MARK_PRESETS_MAX} quick marks`;
  if (presets.some((preset) => (normalizeMarkPresetName(preset.name)?.length ?? 0) > MARK_PRESET_NAME_MAX)) {
    return `Keep each quick mark name to ${MARK_PRESET_NAME_MAX} characters`;
  }
  return null;
}

function isMarkPreset(value: unknown): value is MarkPreset {
  if (!value || typeof value !== "object") return false;
  const { kind, color } = value as { kind?: unknown; color?: unknown };
  return (kind === "highlight" || kind === "underline") && isMarkColor(color);
}

export function normalizeMarkPreset(preset: MarkPreset): MarkPreset {
  const name = normalizeMarkPresetName(preset.name)?.slice(0, MARK_PRESET_NAME_MAX).trim();
  return name ? { kind: preset.kind, color: preset.color, name } : { kind: preset.kind, color: preset.color };
}

export function normalizeMarkPresets(value: unknown): MarkPreset[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const out: MarkPreset[] = [];
  for (const item of value) {
    if (!isMarkPreset(item)) continue;
    const preset = normalizeMarkPreset(item);
    const key = markPresetKey(preset);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(preset);
    if (out.length === MARK_PRESETS_MAX) break;
  }
  return out;
}

export const LEGACY_QUICK_MARK_BUTTONS = ["yellow", "blue", "green", "pink", "purple", "underline"] as const;

export function presetsFromLegacyQuickMarks(value: unknown): MarkPreset[] | null {
  if (!Array.isArray(value)) return null;
  return LEGACY_QUICK_MARK_BUTTONS.filter((button) => value.includes(button)).map((button) =>
    button === "underline" ? { kind: "underline", color: DEFAULT_UNDERLINE_COLOR } : { kind: "highlight", color: button }
  );
}

export function readMarkPresets(saved: { markPresets?: unknown; quickMarks?: unknown } | null | undefined): MarkPreset[] {
  return (
    normalizeMarkPresets(saved?.markPresets) ??
    presetsFromLegacyQuickMarks(saved?.quickMarks) ??
    DEFAULT_MARK_PRESETS.map((preset) => ({ ...preset }))
  );
}

export const GUIDE_KEY_PATTERN = /^(?:\d{4}-\d{2}-\d{2}|ai-guide-[a-z]{1,40}-[a-z0-9]{1,40}-\d{1,3})$/;
export const GUIDE_BLOCK_PATTERN = /^[A-Za-z0-9_-]{0,120}$/;
export const GUIDE_QUOTE_MAX = 4000;
export const GUIDE_CONTEXT_LENGTH = 32;
export const GUIDE_OFFSET_MAX = 2_000_000;
export const GUIDE_HIGHLIGHTS_PER_GUIDE = 1000;

export type GuidePart = "introduction" | "reader";

export type GuideAnchorFields = {
  part: GuidePart;
  startBlock: string;
  startOffset: number;
  endBlock: string;
  endOffset: number;
  exact: string;
  prefix: string;
  suffix: string;
};

function validOffset(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= GUIDE_OFFSET_MAX;
}

export function guideHighlightProblem(input: GuideAnchorFields & { guide: string }): string | null {
  if (!GUIDE_KEY_PATTERN.test(input.guide)) return "Unknown guide";
  if (input.part !== "introduction" && input.part !== "reader") return "Unknown guide part";
  if (!GUIDE_BLOCK_PATTERN.test(input.startBlock) || !GUIDE_BLOCK_PATTERN.test(input.endBlock)) return "Invalid anchor";
  if (!validOffset(input.startOffset) || !validOffset(input.endOffset)) return "Invalid anchor";
  if (!input.exact.trim()) return "Select some text to highlight";
  if (input.exact.length > GUIDE_QUOTE_MAX) return "Select a shorter passage to highlight";
  if (input.startBlock === input.endBlock && input.endOffset - input.startOffset !== input.exact.length) {
    return "Invalid anchor";
  }
  if (input.prefix.length > GUIDE_CONTEXT_LENGTH * 2 || input.suffix.length > GUIDE_CONTEXT_LENGTH * 2) {
    return "Invalid anchor";
  }
  return null;
}

export type GuideAnnotationPatch = {
  body?: string;
  highlightColor?: MarkColor | null;
  underlineColor?: MarkColor | null;
};

export type GuideAnnotationFields = {
  body?: string | null;
  highlightColor?: MarkColor | null;
  underlineColor?: MarkColor | null;
};

export function guidePatchProblem(patch: GuideAnnotationPatch): string | null {
  const colors = markColorsProblem(patch.highlightColor, patch.underlineColor);
  if (colors) return colors;
  if (patch.body === undefined && patch.highlightColor === undefined && patch.underlineColor === undefined) {
    return "Choose a highlight, an underline, or a note";
  }
  if (patch.body !== undefined && normalizeAnnotationBody(patch.body).length > ANNOTATION_BODY_MAX) {
    return "Annotation text is too long";
  }
  return null;
}

export function applyGuidePatch(
  existing: GuideAnnotationFields | null | undefined,
  patch: GuideAnnotationPatch
): { body: string; highlightColor: MarkColor | undefined; underlineColor: MarkColor | undefined; keep: boolean } {
  const body = patch.body === undefined ? existing?.body ?? "" : normalizeAnnotationBody(patch.body);
  const highlightColor =
    patch.highlightColor === undefined ? existing?.highlightColor ?? undefined : patch.highlightColor ?? undefined;
  const underlineColor =
    patch.underlineColor === undefined ? existing?.underlineColor ?? undefined : patch.underlineColor ?? undefined;
  return { body, highlightColor, underlineColor, keep: !!body.trim() || !!highlightColor || !!underlineColor };
}

export function mergeGuideImport(
  existing: GuideAnnotationFields,
  incoming: GuideAnnotationFields
): { body: string; highlightColor: MarkColor | undefined; underlineColor: MarkColor | undefined } {
  const saved = normalizeAnnotationBody(existing.body ?? "");
  const added = normalizeAnnotationBody(incoming.body ?? "");
  return {
    body: saved && added && saved !== added ? `${saved}\n\n${added}` : saved || added,
    highlightColor: existing.highlightColor ?? incoming.highlightColor ?? undefined,
    underlineColor: existing.underlineColor ?? incoming.underlineColor ?? undefined,
  };
}

export function sameGuideAnchor(a: GuideAnchorFields, b: GuideAnchorFields): boolean {
  return (
    a.part === b.part &&
    a.startBlock === b.startBlock &&
    a.startOffset === b.startOffset &&
    a.endBlock === b.endBlock &&
    a.endOffset === b.endOffset &&
    a.exact === b.exact
  );
}
