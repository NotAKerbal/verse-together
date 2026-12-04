export type DiffSegment = {
  kind: "equal" | "change";
  primary: string[];
  compare: string[];
};

export type AlignedDiffSlice = {
  kind: "equal" | "change";
  primary: string;
  compare: string;
};

function tokenizeWords(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

function normalizeWord(word: string): string {
  const normalized = word.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  return normalized || word;
}

function buildLcsTable(sourceWords: string[], targetWords: string[]): number[][] {
  const rows = sourceWords.length;
  const cols = targetWords.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () => Array(cols + 1).fill(0));

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      if (sourceWords[i] === targetWords[j]) {
        table[i][j] = table[i + 1][j + 1] + 1;
      } else {
        table[i][j] = Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
  }
  return table;
}

export function computeInlineDiffSegments(primaryText: string, compareText: string): DiffSegment[] {
  const primaryWords = tokenizeWords(primaryText);
  const compareWords = tokenizeWords(compareText);
  const primaryKeys = primaryWords.map(normalizeWord);
  const compareKeys = compareWords.map(normalizeWord);
  const table = buildLcsTable(primaryKeys, compareKeys);

  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  let pendingPrimary: string[] = [];
  let pendingCompare: string[] = [];

  function flushPendingChange() {
    if (pendingPrimary.length === 0 && pendingCompare.length === 0) return;
    segments.push({
      kind: "change",
      primary: pendingPrimary,
      compare: pendingCompare,
    });
    pendingPrimary = [];
    pendingCompare = [];
  }

  function pushEqualWord(word: string) {
    const last = segments[segments.length - 1];
    if (last?.kind === "equal") {
      last.primary.push(word);
    } else {
      segments.push({ kind: "equal", primary: [word], compare: [word] });
    }
  }

  while (i < primaryWords.length || j < compareWords.length) {
    if (i < primaryWords.length && j < compareWords.length && primaryKeys[i] === compareKeys[j]) {
      flushPendingChange();
      pushEqualWord(primaryWords[i]);
      i += 1;
      j += 1;
      continue;
    }

    if (i < primaryWords.length && (j >= compareWords.length || table[i + 1][j] >= table[i][j + 1])) {
      pendingPrimary.push(primaryWords[i]);
      i += 1;
    } else if (j < compareWords.length) {
      pendingCompare.push(compareWords[j]);
      j += 1;
    }
  }
  flushPendingChange();
  return segments;
}

export function alignInlineDiffSlices(primaryText: string, compareText: string): AlignedDiffSlice[] {
  const segments = computeInlineDiffSegments(primaryText, compareText);
  const tokens = [...primaryText.matchAll(/\S+/g)];
  let tokenIndex = 0;
  let sourceOffset = 0;

  return segments.map((segment) => {
    tokenIndex += segment.primary.length;
    const lastToken = tokens[tokenIndex - 1];
    const end =
      tokenIndex === tokens.length
        ? primaryText.length
        : segment.primary.length
          ? lastToken.index! + lastToken[0].length
          : sourceOffset;
    const primary = primaryText.slice(sourceOffset, end);
    sourceOffset = end;
    return {
      kind: segment.kind,
      primary,
      compare: segment.compare.join(" "),
    };
  });
}
