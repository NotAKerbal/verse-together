import { describe, expect, test } from "vitest";
import { parser } from "@lezer/markdown";
import { hashtagsIn, maskWithSyntax, wikiLinkMatches, wikiLinkTarget, wikiLinksIn, wikiTitleKey } from "../shared/noteLinks";
import { maskMarkdown, noteHashtags, noteLinkIndex, noteVerseRefs, noteWikiLinks } from "../convex/noteMarkdown";

describe("note wiki links", () => {
  test("reads [[targets]] once each, ignoring aliases, case and code", () => {
    const body = [
      "See [[Light of Christ]] and [[light  of christ]] again.",
      "Also [[Covenants|my covenants note]].",
      "`[[Not a link]]`",
      "```",
      "[[Also not a link]]",
      "```",
      "Empty [[ ]] and broken [[half",
    ].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Light of Christ", "Covenants"]);
  });

  test("keys compare titles the way note titles are saved", () => {
    expect(wikiTitleKey("  Light   of CHRIST ")).toBe("light of christ");
    expect(wikiTitleKey("Study_2026")).toBe(wikiTitleKey("Study2026"));
  });

  test("long link targets are kept", () => {
    const target = "long ".repeat(60).trim();
    expect(noteWikiLinks(`[[${target}]]`)).toEqual([target]);
  });

  test("links that share their first 120 characters stay separate", () => {
    const start = "word ".repeat(30);
    expect(noteWikiLinks(`[[${start}one]] [[${start}two]]`)).toEqual([`${start}one`, `${start}two`]);
  });

  test("skips multi-line fenced code and keeps the prose after it", () => {
    const body = ["````md", "[[In code]] #code", "```", "still code", "````", "After [[Real]] #real", "~~~", "#tilde", "~~~"].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Real"]);
    expect(noteHashtags(body)).toEqual(["real"]);
  });

  test("a quote ends its fence, and the fence after it is its own", () => {
    const body = ["> ~~~", "> [[Hidden]] #hidden", "", "[[Shown]] #shown", "~~~", "[[Code]]", "~~~", "[[After]]"].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Shown", "After"]);
    expect(noteHashtags(body)).toEqual(["shown"]);
  });

  test("a fence in a nested quote ends where that quote ends", () => {
    const body = ["> > ~~~", "> > [[Hidden]]", "> [[Shown]] #shown", "> > ~~~", "> > [[Code]]"].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Shown"]);
    expect(noteHashtags(body)).toEqual(["shown"]);
  });

  test("a fence in a list item ends with the item", () => {
    const body = ["- ~~~", "  [[Example]] #example", "  ~~~", "- [[Item]]", "- ~~~", "  [[Open]]", "[[Real]] #real"].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Item", "Real"]);
    expect(noteHashtags(body)).toEqual(["real"]);
  });

  test("skips fences inside a quote", () => {
    const body = ["> ~~~", "> [[Hidden]] #hidden", "> ~~~", "[[Shown]]"].join("\n");
    expect(noteWikiLinks(body)).toEqual(["Shown"]);
    expect(noteHashtags(body)).toEqual([]);
  });
});

describe("note hashtags", () => {
  test("reads #tags in lower case, skipping headings, numbers, link anchors and code", () => {
    const body = [
      "# A heading",
      "Thinking about #Faith and #covenants, (#Questions).",
      "Verse 4 is #4 in the list; see [John 1:4](/browse/newtestament/john/1#v-4).",
      "`#code` stays out. Trailing #study-notes- and #faith again.",
    ].join("\n");
    expect(noteHashtags(body)).toEqual(["faith", "covenants", "questions", "study-notes"]);
  });
});

describe("note verse references", () => {
  test("reads verse links with their ranges, chapter links, and a scripture source", () => {
    const body = [
      "> In him was life",
      "[John 1:4–5](/browse/new-testament/john/1#v-4)",
      "[D&C 88:6, 8–9](/browse/dnc/sections/88#v-6)",
      "[Mosiah 15](/browse/bookofmormon/mosiah/15)",
      "[Elsewhere](https://example.com/browse/x/y/1)",
      "[Again](/browse/newtestament/john/1#v-4)",
    ].join("\n");
    const source = { kind: "scripture", label: "Moroni 7", href: "/browse/bookofmormon/moroni/7", volume: "bookofmormon", book: "moroni", chapter: 7 };
    const refs = noteVerseRefs(body, source).map(({ volume, book, chapter, verseStart, verseEnd }) => [volume, book, chapter, verseStart, verseEnd]);
    expect(refs).toEqual([
      ["bookofmormon", "moroni", 7, null, null],
      ["newtestament", "john", 1, 4, 5],
      ["doctrineandcovenants", "sections", 88, 6, 6],
      ["doctrineandcovenants", "sections", 88, 8, 9],
      ["bookofmormon", "mosiah", 15, null, null],
      ["newtestament", "john", 1, 4, 4],
    ]);
  });

  test("gives each verse run its own anchor and skips links it can't decode", () => {
    const refs = noteVerseRefs("[D&C 88:6, 8–9](/browse/dnc/sections/88?view=a#v-6) [John](/browse/newtestament/%/1) [Bad](/browse/%E0%A4%A/john/1#v-2)");
    expect(refs.map((row) => row.href)).toEqual(["/browse/dnc/sections/88?view=a#v-6", "/browse/dnc/sections/88?view=a#v-8"]);
  });

  test("ignores sources that aren't scripture", () => {
    expect(noteVerseRefs("", { kind: "guide", label: "Lesson", href: "/come-follow-me/x" })).toEqual([]);
  });
});

describe("note link index", () => {
  test("keeps at most 500 links, tags and verses per note", () => {
    const body = Array.from({ length: 600 }, (_, index) => `[[Note ${index}]] #tag${index} [v](/browse/newtestament/john/1#v-${index + 1})`).join("\n");
    const index = noteLinkIndex(body);
    expect([index.links.length, index.tags.length, index.verses.length]).toEqual([500, 500, 500]);
  });

  test("merges stored tags with inline ones", () => {
    const index = noteLinkIndex("About #Faith and [[Hope]]", null, ["Lesson", "faith"]);
    expect(index).toEqual({ verses: [], links: ["Hope"], tags: ["lesson", "faith"] });
  });
  test("escaped brackets, links and tags are plain text, not index entries", () => {
    const body = "\\[Matthew 1:2\\](/browse/newtestament/matthew/1#v-2) \\[\\[Faith\\]\\] \\#prayer \\\\[John](/browse/newtestament/john/1#v-1)";
    const index = noteLinkIndex(body);
    expect(index.verses.map((ref) => [ref.book, ref.chapter, ref.verseStart])).toEqual([["john", 1, 1]]);
    expect(index.links).toEqual([]);
    expect(index.tags).toEqual([]);
  });
  test("an escaped character still ends a tag and still belongs to a link's address", () => {
    expect(noteHashtags("plant\\.#faith and #hope")).toEqual(["hope"]);
    const refs = noteVerseRefs("[John 1:1](/browse/newtestament/john/1?view=a\\&b=c#v-1)");
    expect(refs.map((ref) => [ref.book, ref.chapter, ref.verseStart, ref.href])).toEqual([["john", 1, 1, "/browse/newtestament/john/1?view=a&b=c#v-1"]]);
  });
  test("escaped backticks don't start code, and private-use characters stay as written", () => {
    expect(noteHashtags("\\` #faith \\` and more")).toEqual(["faith"]);
    expect(noteWikiLinks("[[Plan \ue023 A]] [[Covenants \\& Grace]]")).toEqual(["Plan \ue023 A", "Covenants & Grace"]);
    expect(wikiLinkTarget(" Covenants \\& Grace ")).toBe("Covenants & Grace");
  });
  test("the editor and the index read escaped wiki delimiters the same way", () => {
    const text = "[[A\\|B]] \\[[Plan]] [[Real|shown]]";
    const matches = Array.from(wikiLinkMatches(maskMarkdown(text), text));
    expect(matches.map(({ target, hasAlias }) => [target, hasAlias])).toEqual([
      ["A|B", false],
      ["Real", true],
    ]);
    expect(noteWikiLinks(text)).toEqual(["A|B", "Real"]);
  });

  test("a backslash inside code is literal, so code still hides what it holds", () => {
    expect(noteHashtags("`code #hidden\\` #visible")).toEqual(["visible"]);
    expect(noteWikiLinks("``a ` [[Hidden]] `` [[Shown]]")).toEqual(["Shown"]);
    const markdown = "# Title\r\n```\r\n[[Fenced]]\r\n```\r\nA \\[x\\] `y` [[Z]]";
    expect(maskMarkdown(markdown)).toHaveLength(markdown.length);
    expect(noteWikiLinks(markdown)).toEqual(["Z"]);
  });
  test("a code span stays inside its own paragraph, and code hides a pipe from the alias", () => {
    expect(noteLinkIndex("A `\n\n[[Keep]] #keep\n\nB `")).toEqual({ verses: [], links: ["Keep"], tags: ["keep"] });
    expect(noteWikiLinks("A `x\ny` [[After]]")).toEqual(["After"]);
    expect(noteHashtags("# Title `\nnext ` #tag")).toEqual(["tag"]);
    expect(noteWikiLinks("[[A `x|y`]]")).toEqual(["A `x|y`"]);
  });
  test("code in a quote can run across its lines, and list items keep their own code", () => {
    expect(noteLinkIndex("> a `\n> [[Example]] #example `\n\n[[After]]")).toEqual({ verses: [], links: ["After"], tags: [] });
    expect(noteWikiLinks("- a `\n    - b [[Link]]\n- c `")).toEqual(["Link"]);
  });
  test("a note that needs parsing past a page's budget is left out of that page's index rather than guessed", () => {
    const markdown = "a `[[x]]` b [[z]]";
    expect(noteLinkIndex(markdown, null, [], { notes: 0, paragraphs: 0 })).toEqual({ verses: [], links: [], tags: [] });
    const source = { kind: "scripture", label: "John 1", href: "/browse/newtestament/john/1", volume: "newtestament", book: "john", chapter: 1 };
    const kept = noteLinkIndex(markdown, source, ["Study"], { notes: 0, paragraphs: 0 });
    expect([kept.verses.map((ref) => ref.book), kept.links, kept.tags]).toEqual([["john"], [], ["study"]]);
    expect(noteLinkIndex("[[plain]] #tag", null, [], { notes: 0, paragraphs: 0 })).toEqual({ verses: [], links: ["plain"], tags: ["tag"] });
    const budget = { notes: 100, paragraphs: 0 };
    expect(noteLinkIndex(markdown, null, [], budget).links).toEqual(["z"]);
    expect(budget.notes).toBe(100 - markdown.length);
  });

  test("backticks in a link's address or title don't start code, and indented code inside a quote is code", () => {
    expect(noteLinkIndex('[Source](https://example.org "Use the ` delimiter") [[Prayer]] #study `example`')).toEqual({
      verses: [],
      links: ["Prayer"],
      tags: ["study"],
    });
    expect(noteWikiLinks('![Art](/a.png "a ` b") [[Seen]]\n\n[ref]: /x "c ` d"\n\n[[Also]] `e`')).toEqual(["Seen", "Also"]);
    expect(noteLinkIndex(">     [[Prayer]] #study")).toEqual({ verses: [], links: [], tags: [] });
    expect(noteWikiLinks(" \t[[Tabbed]]")).toEqual([]);
  });

  test("a large note full of links and code indexes quickly and keeps the first 500 links", () => {
    const markdown = Array.from({ length: 17000 }, (_, index) => `[[Note ${index}]] \`c\``).join(" ").slice(0, 199000);
    const started = performance.now();
    const index = noteLinkIndex(markdown);
    expect(index.links).toHaveLength(500);
    expect(performance.now() - started).toBeLessThan(2000);
  });
  test("the index finds code and escapes as the editor's full Markdown parser does", () => {
    const tricky = [
      '[Source](https://example.org "Use the ` delimiter") [[Prayer]] #study `example`',
      '![Art](/a.png "a ` b") [[Seen]]\n\n[ref]: /x "c ` d"\n\n[[Also]]',
      ">     [[Prayer]] #study",
      " \t[[Tabbed]]",
      "> a `\n> [[E]] #e `\n\n[[After]]",
      "- a `\n    - b [[Link]]\n- c `",
      "`code #hidden\\` #visible",
      "A `\n\n[[Keep]] #keep\n\nB `",
      "<!-- \\[[Plan]] --> [[Real]]",
      "x](a `[[Hidden]]` c) [[Shown]]",
      "[John 1:1]: See `[[Draft]]` for context. [[Real]]",
      "\\[a](b `[[Draft]]` c) [[Real]]",
      "[a](See `[[Draft]]` here) [[Real]]",
      "-     [[Prayer]] #study",
      "> 1.     [[Prayer]] #study",
      '[x]: /url "a ` b"\n\n[[After]] `c`',
      '[Source](<https://example.org/a b> "t ` u") [[Prayer]] `x`',
      "[Source](https://example.org 'A writer\\'s ` example') [[Prayer]] #study `example`",
      '[Source](https://example.org/a\\(b "say \\"hi\\" ` now") [[Prayer]] `x`',
      "Write an unfinished link (e.g. `[label](url`) then see [[Prayer]] #study and `preview`.",
      `[Source](https://example.org "a \` b") [[Prayer]] #study \`x\`\n\n${"Unrelated prose. ".repeat(600)}`,
      '> [Source](https://example.org "a ` b") then\n> [[Prayer]] #study `x`',
      '- [Source](https://example.org "a ` b")\n  [[Prayer]] #study `x`',
      "> [Source](https://example.org) `example\n-\n> [[Draft]] #draft`",
      '[a](https://e.org/x_(y) "t ` u") [[Prayer]] `x`',
    ];
    for (const text of tricky) {
      const editor = maskWithSyntax(text, 0, parser.parse(text));
      const index = maskMarkdown(text);
      expect([wikiLinksIn(text, index), hashtagsIn(index)], text).toEqual([wikiLinksIn(text, editor), hashtagsIn(editor)]);
    }
  });
  test("notes with a link and code in each still all index within one page's budget", () => {
    const note = `# Study\n\nRead [John 1](/browse/newtestament/john/1#v-1) and \`compare\` with [[Prayer]] #study.\n\n${"Template prose line.\n".repeat(80)}`;
    const budget = { notes: 1_000_000, paragraphs: 1_000_000 };
    const pages = Array.from({ length: 25 }, () => noteLinkIndex(note, null, [], budget));
    expect(pages.every((index) => index.links.includes("Prayer") && index.tags.includes("study") && index.verses.length === 1)).toBe(true);
  });

  test("re-reading long paragraphs with links can't push a later short note out of the page", () => {
    const paragraph = `See [John 1](/browse/newtestament/john/1) and \`code\` ${"word ".repeat(1500)}`;
    const long = `${paragraph}\n\n${"Prose. ".repeat(517)}`;
    const budget = { notes: 1_000_000, paragraphs: 1_000_000 };
    for (let index = 0; index < 5; index++) noteLinkIndex(long, null, [], budget);
    const short = noteLinkIndex("[[Grace]] #grace `x` [John 1:1](/browse/newtestament/john/1#v-1)", null, [], budget);
    expect([short.links, short.tags, short.verses.length]).toEqual([["Grace"], ["grace"], 1]);
  });

  test("an unfinished link with a long run of spaces doesn't slow the index", () => {
    const markdown = `[a](${" ".repeat(50_000)} \`code\` [[After]]`;
    const started = performance.now();
    expect(noteWikiLinks(markdown)).toEqual(["After"]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
