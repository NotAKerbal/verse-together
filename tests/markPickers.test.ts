import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

const convex = vi.hoisted(() => ({
  saved: undefined as unknown,
  save: vi.fn(async (args: { presets: unknown }) => ({ markPresets: args.presets })),
}));
vi.mock("convex/react", () => ({
  useQuery: () => convex.saved,
  useMutation: () => Object.assign(convex.save, { withOptimisticUpdate: () => convex.save }),
}));
// The app's "@/" paths, which the shared Vitest config doesn't alias.
vi.mock("@/lib/selectionPopover", () => import("../src/lib/selectionPopover"));
vi.mock("@/lib/preferences", () => import("../src/lib/preferences"));
vi.mock("@/lib/appData", () => ({ getReaderPreferences: vi.fn(), saveReaderPreferences: vi.fn() }));
vi.mock("@/features/annotations/MarkSample", () => import("../src/features/annotations/MarkSample"));
vi.mock("@/features/annotations/MarkStylePicker", () => import("../src/features/annotations/MarkStylePicker"));
vi.mock("@/features/annotations/verseAnnotations", () => import("../src/features/annotations/verseAnnotations"));
vi.mock("@/app/account/page.module.css", () => import("../src/app/account/page.module.css"));
vi.mock("@/features/notes/useConvexSignedIn", () => ({ useConvexSignedIn: () => ({ user: { id: "u" }, ready: true, loading: false }) }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "u" }, promptSignIn: vi.fn() }) }));

import VerseActionBar, { CustomMark, markAction, type VerseQuickMarks } from "../src/components/VerseActionBar";
import MarkStylePicker from "../src/features/annotations/MarkStylePicker";
import { noteSignInPrompt } from "../src/features/notes/noteSignIn";
import QuickMarkSettings from "../src/features/annotations/QuickMarkSettings";
import ReaderSettings from "../src/components/ReaderSettings";
import { getDefaultPreferences } from "../src/lib/preferences";
import { selectionMarks, type MarkPreset, type VerseAnnotation } from "../src/features/annotations/verseAnnotations";

const row = (verse: number, extra: Partial<VerseAnnotation> = {}): VerseAnnotation => ({
  id: `a${verse}`,
  verse,
  body: "",
  visibility: "private",
  highlight_color: null,
  user_id: "me",
  is_mine: true,
  created_at: "2026-10-01T00:00:00.000Z",
  updated_at: "2026-10-01T00:00:00.000Z",
  ...extra,
});

const blessings: MarkPreset = { kind: "highlight", color: "yellow", name: "Blessings" };
const redUnderline: MarkPreset = { kind: "underline", color: "red" };

function quickMarks(extra: Partial<VerseQuickMarks> = {}): VerseQuickMarks {
  return {
    presets: [blessings, redUnderline],
    marks: selectionMarks([row(1), row(2)]),
    status: "ready",
    onMark: vi.fn(),
    onSignIn: vi.fn(),
    ...extra,
  };
}

/** Each element's opening tag that matches. */
function tags(html: string, pattern: RegExp) {
  return (html.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((tag) => pattern.test(tag));
}

describe("MarkStylePicker", () => {
  test("a saved custom color is selected, previewed, and editable", () => {
    const html = renderToStaticMarkup(createElement(MarkStylePicker, {
      value: { kind: "underline", color: "#12ab89" }, onChange: () => {}, label: "Mark",
    }));
    const checked = tags(html, /aria-checked="true"/);
    expect(checked[1]).toContain('aria-label="#12AB89"');
    expect(checked[1]).toContain('--mark-picker-swatch:#12ab89');
    expect(html).toContain('type="color"');
    expect(html).toContain('aria-label="Mark custom color"');
    expect(html).toContain('value="#12ab89"');
    expect(html).toContain('class="mark-custom-swatch" style="background-color:#12ab89" aria-hidden="true"');
    expect(html).not.toContain("undefined underline");
  });
  test("the reader's custom colors are offered after the palette, once each, and a palette color opens the custom picker on its swatch", () => {
    const html = renderToStaticMarkup(createElement(MarkStylePicker, {
      value: { kind: "highlight", color: "blue" }, onChange: () => {}, label: "Mark",
      customColors: ["#12ab89", "#8040e0", "#12ab89", "yellow"],
    }));
    const colors = tags(html, /class="mark-picker-color"/).map((tag) => tag.match(/data-color="([^"]+)"/)?.[1]);
    expect(colors).toEqual(["red", "yellow", "blue", "green", "pink", "purple", "#12ab89", "#8040e0"]);
    expect(tags(html, /data-color="#8040e0"/)[0]).toContain("--mark-picker-swatch:#8040e0");
    // Not chosen: the custom picker opens on the blue swatch, not a fixed color.
    expect(tags(html, /type="color"/)[0]).toContain('value="#6ea5e6"');
  });

  test("two radio groups, the chosen style and color checked and the only stops for Tab", () => {
    const html = renderToStaticMarkup(
      createElement(MarkStylePicker, { value: { kind: "underline", color: "blue" }, onChange: () => {}, label: "Quick mark 2" })
    );
    expect(html).toContain('role="radiogroup" aria-label="Quick mark 2 style"');
    expect(html).toContain('role="radiogroup" aria-label="Quick mark 2 color"');
    const radios = tags(html, /role="radio"/);
    expect(radios).toHaveLength(8);
    const checked = tags(html, /aria-checked="true"/);
    expect(checked).toHaveLength(2);
    expect(checked.every((tag) => tag.includes('tabindex="0"'))).toBe(true);
    expect(tags(html, /tabindex="0"/)).toHaveLength(2);
    expect(checked[1]).toContain('aria-label="Blue"');
    // Swatches draw as the chosen kind.
    expect(html).toContain('class="mark-picker" data-kind="underline"');
    expect(html).not.toContain("<select");
  });

  test("a style that is already another quick mark can't be picked, and says why", () => {
    const html = renderToStaticMarkup(
      createElement(MarkStylePicker, {
        value: { kind: "highlight", color: "yellow" },
        onChange: () => {},
        label: "New quick mark",
        unavailable: ({ kind, color }) => (kind === "underline" || color === "green" ? "already quick mark 1" : null),
      })
    );
    const green = tags(html, /data-color="green"/)[0];
    expect(green).toContain('aria-disabled="true"');
    expect(green).toContain('aria-label="Green, already quick mark 1"');
    // Every underline color taken: the kind itself can't be picked.
    const underline = tags(html, /class="mark-picker-kind"/)[1];
    expect(underline).toContain('aria-disabled="true"');
    expect(tags(html, /data-color="blue"/)[0]).not.toContain("aria-disabled");
  });
});

describe("selection menu", () => {
  const props = {
    visible: true,
    anchorRect: { top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10 },
    hasSelection: true,
    selectionReference: "Ruth 1:16–17",
    selectedText: "Whither thou goest",
    onClear: () => {},
    onNote: () => {},
    onResources: () => {},
  };

  test("the marks row is only mark samples, then the other-styles toggle and close", () => {
    const html = renderToStaticMarkup(createElement(VerseActionBar, { ...props, quickMarks: quickMarks() }));
    const [named, plain] = tags(html, /class="selection-preset"/);
    expect(named).toContain('aria-label="Blessings (yellow highlight)"');
    expect(named).toContain('title="Blessings (yellow highlight)"');
    expect(plain).toContain('aria-label="Red underline"');
    expect(html).not.toContain(">Blessings<");
    const toggle = tags(html, /class="selection-more-marks"/)[0];
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('aria-label="Other styles and colors"');
    expect(html).toContain('aria-label="Clear selection"');
    expect(html).toContain('aria-label="Selection actions for Ruth 1:16–17"');
  });

  test("one row of actions with one-word labels and no subtitles, the rest behind More", () => {
    const html = renderToStaticMarkup(createElement(VerseActionBar, { ...props, quickMarks: quickMarks(), shareHref: "/share/x" }));
    const labels = [...html.matchAll(/class="selection-action"[^>]*>(?:<svg[\s\S]*?<\/svg>)<span[^>]*>([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(labels).toEqual(["Note", "Copy", "More"]);
    expect(tags(html, /aria-expanded="false"/).length).toBe(2);
    expect(html).not.toContain("Annotate");
    expect(html).not.toContain("Resources");
    expect(html).not.toContain("selection-action-description");
  });

  test("Note waits while it adds and shows a failure to retry", () => {
    const adding = renderToStaticMarkup(createElement(VerseActionBar, { ...props, notePending: true }));
    expect(adding).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"/);
    expect(adding).toContain("Adding…");
    const failed = renderToStaticMarkup(createElement(VerseActionBar, { ...props, noteError: "Couldn't add that to your note. Try again." }));
    expect(failed).toContain('role="alert">Couldn&#x27;t add that to your note. Try again.</p>');
  });

  test("a session that couldn't be verified offers sign-in instead of a Note that never enables", () => {
    const html = renderToStaticMarkup(
      createElement(VerseActionBar, { ...props, noteSignIn: { message: "Your session couldn't be verified.", href: "/sign-in?reauthenticate=true", label: "Sign in again to add notes" } })
    );
    expect(html).toContain('href="/sign-in?reauthenticate=true"');
    expect(html).toContain("Sign in again to add notes");
    expect(html).not.toMatch(/aria-busy="true"/);
  });

  test("Note asks to sign in again once the session is refused, also after the provider drops the user", () => {
    const refused = { user: false, ready: false, loading: false, authError: "Your session couldn't be verified. Sign in again." };
    expect(noteSignInPrompt(refused)).toEqual({ message: "Your session couldn't be verified.", action: "sign-in" });
    expect(noteSignInPrompt({ ...refused, authError: null, user: true })).toMatchObject({ action: "sign-in" });
    expect(noteSignInPrompt({ ...refused, authError: null, unverifiedSession: true })).toMatchObject({ action: "sign-in" });
    expect(noteSignInPrompt({ ...refused, authError: null, pendingDeletion: true })).toEqual({ message: "Your account is being deleted.", action: "finish-deletion" });
    expect(noteSignInPrompt({ ...refused, loading: true })).toBeNull();
    expect(noteSignInPrompt({ user: false, ready: false, loading: false, authError: null })).toBeNull();
    expect(noteSignInPrompt({ user: true, ready: true, loading: false, authError: null })).toBeNull();
  });

  test("a selection that can't be marked says why in place of the marks", () => {
    const html = renderToStaticMarkup(createElement(VerseActionBar, { ...props, marksBlocked: "Select a shorter passage to annotate" }));
    expect(html).toContain("Select a shorter passage to annotate");
    expect(html).not.toContain("selection-preset");
  });
});

describe("other styles and colors", () => {
  const custom = (marks: VerseQuickMarks) => renderToStaticMarkup(createElement(CustomMark, { quickMarks: marks }));

  test("starts from the first preset's style and applies it to every selected verse", () => {
    const html = custom(quickMarks({ marks: selectionMarks([row(1, { highlight_color: "yellow" }), row(2)]) }));
    expect(html).toContain('aria-label="Mark style"');
    expect(html).toContain('aria-label="Mark color"');
    expect(html).toContain("<span>Apply yellow highlight</span>");
    expect(tags(html, /class="selection-custom-apply"/)[0]).toContain('data-state="mixed"');
  });

  test("removes a mark every selected verse has", () => {
    const html = custom(quickMarks({ marks: selectionMarks([row(1, { highlight_color: "yellow" })]) }));
    expect(html).toContain("<span>Remove yellow highlight</span>");
  });

  test("custom-colored presets preview in their color, and the reader's custom colors are offered again", () => {
    const promises: MarkPreset = { kind: "highlight", color: "#12ab89", name: "Promises" };
    const onSelection = row(1, { underline: true, underline_color: "#8040e0" });
    const marks = quickMarks({ presets: [promises, redUnderline], marks: selectionMarks([onSelection, row(2)]) });
    const bar = renderToStaticMarkup(createElement(VerseActionBar, {
      visible: true, anchorRect: { top: 10, left: 10, right: 20, bottom: 20, width: 10, height: 10 }, hasSelection: true,
      selectionReference: "Ruth 1:16", selectedText: "Whither thou goest", onClear: () => {}, quickMarks: marks,
    }));
    expect(tags(bar, /class="selection-preset"/)[0]).toContain('aria-label="Promises (#12ab89 highlight)"');
    expect(tags(bar, /class="mark-sample"/)[0]).toContain("--mark-highlight:#12ab8955");
    const html = custom(marks);
    expect(html).toContain("<span>Apply #12ab89 highlight</span>");
    const colors = tags(html, /class="mark-picker-color"/).map((tag) => tag.match(/data-color="([^"]+)"/)?.[1]);
    expect(colors.slice(6)).toEqual(["#12ab89", "#8040e0"]);
    expect(html).toContain('aria-label="Mark custom color"');
  });

  test("loading and signed-out marks stay focusable and say why", () => {
    const loading = custom(quickMarks({ status: "loading" }));
    expect(tags(loading, /class="selection-custom-apply"/)[0]).toContain('aria-disabled="true"');
    expect(loading).toContain('title="Loading your marks…"');
    expect(custom(quickMarks({ status: "signedOut" }))).toContain('title="Sign in to mark verses"');
    expect(custom(quickMarks({ presets: [] }))).toContain("<span>Apply yellow highlight</span>");
  });

  test("a mark applies through onMark, asks a signed-out reader to sign in, and waits while loading", () => {
    const ready = quickMarks();
    const style = { kind: "underline", color: "purple" } as const;
    markAction(ready)(style);
    expect(ready.onMark).toHaveBeenCalledWith(style);
    const signedOut = quickMarks({ status: "signedOut" });
    markAction(signedOut)(blessings);
    expect(signedOut.onSignIn).toHaveBeenCalled();
    expect(signedOut.onMark).not.toHaveBeenCalled();
    const loading = quickMarks({ status: "loading" });
    markAction(loading)(blessings);
    expect(loading.onMark).not.toHaveBeenCalled();
    expect(loading.onSignIn).not.toHaveBeenCalled();
  });
});

describe("account quick-mark settings", () => {
  test("each preset has a name field and a visual style and color picker, with no dropdowns", () => {
    convex.saved = { showFootnotes: true, fontScale: 1, fontFamily: "serif", comparisonView: "inline", markPresets: [blessings, redUnderline] };
    const html = renderToStaticMarkup(createElement(QuickMarkSettings));
    expect(html).not.toContain("<select");
    const names = tags(html, /<input[^>]*type="text"/);
    expect(names).toHaveLength(3); // two presets and the add row
    expect(names[0]).toContain('aria-label="Quick mark 1 name"');
    expect(names[0]).toContain('value="Blessings"');
    expect(names[0]).toContain('maxLength="40"');
    expect(names[1]).toContain('value=""');
    expect(names[2]).toContain('aria-label="New quick mark name"');
    expect(html).toContain('aria-label="Quick mark 1 style"');
    expect(html).toContain('aria-label="Quick mark 2 color"');
    expect(html).toContain('aria-label="New quick mark color"');
    expect(html).toContain('aria-label="Move Blessings (yellow highlight) down"');
    expect(html).toContain('aria-label="Remove red underline"');
    // The add row offers the next free mark (a red highlight); the yellow highlight is quick mark 1 already.
    expect(html).toContain("Add red highlight");
    expect(html).toContain('aria-label="Yellow, already quick mark 1"');
    expect(html).toContain("up to 40 characters");
  });

  test("named defaults are not the defaults: Restore defaults can clear the names", () => {
    convex.saved = { showFootnotes: true, fontScale: 1, fontFamily: "serif", comparisonView: "inline", markPresets: undefined };
    const plain = renderToStaticMarkup(createElement(QuickMarkSettings));
    expect(plain).toMatch(/aria-disabled="true"[^>]*>Restore defaults/);
    convex.saved = {
      showFootnotes: true,
      fontScale: 1,
      fontFamily: "serif",
      comparisonView: "inline",
      markPresets: [
        { kind: "highlight", color: "yellow", name: "Blessings" },
        { kind: "highlight", color: "blue" },
        { kind: "highlight", color: "green" },
        { kind: "highlight", color: "pink" },
        { kind: "highlight", color: "purple" },
        { kind: "underline", color: "red" },
      ],
    };
    const named = renderToStaticMarkup(createElement(QuickMarkSettings));
    expect(named).not.toMatch(/aria-disabled="true"[^>]*>Restore defaults/);
  });
  test("a custom-colored quick mark is listed in its color and offered to every picker, the add row's too", () => {
    convex.saved = {
      showFootnotes: true, fontScale: 1, fontFamily: "serif", comparisonView: "inline",
      markPresets: [{ kind: "underline", color: "#12ab89", name: "Promises" }, blessings],
    };
    const html = renderToStaticMarkup(createElement(QuickMarkSettings));
    expect(tags(html, /class="mark-sample"[^>]*data-color="#12ab89"/)[0]).toContain("--mark-underline:#12ab89");
    // Two presets' pickers and the add row's each offer it.
    expect(tags(html, /class="mark-picker-color"[^>]*data-color="#12ab89"/)).toHaveLength(3);
    expect(tags(html, /type="color"/)).toHaveLength(3);
  });
});

describe("reader settings", () => {
  test("keeps quick-mark customization on the Settings page, outside the compact reader menu", () => {
    const html = renderToStaticMarkup(createElement(ReaderSettings, {
      open: true, onClose: () => {}, prefs: getDefaultPreferences(), onChange: () => {},
    }));
    expect(html).toContain("Typeface");
    expect(html).toContain("Text width");
    expect(html).not.toContain("Quick marks");
    expect(html).not.toContain("Customize");
    expect(html).not.toContain('type="color"');
  });
});
