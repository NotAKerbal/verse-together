import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import VerseActionBar, { type VerseActionAnchorRect, type VerseQuickMarks } from "../../src/components/VerseActionBar";
import { quickMarkPatch, selectionMarks, type MarkPreset, type VerseAnnotation } from "../../src/features/annotations/verseAnnotations";
import VerseMarkedText from "../../src/features/annotations/VerseMarkedText";
import "../../src/app/globals.css";

const verseText = "Wherefore she went forth out of the place where she was, and her two daughters in law with her; and they went on the way to return unto the land of Judah.";
const seed: VerseAnnotation = {
  id: "qa-verse-7", verse: 7, body: "", visibility: "private", highlight_color: "yellow",
  user_id: "synthetic-reader", is_mine: true,
  created_at: "2026-10-25T12:00:00.000Z", updated_at: "2026-10-25T12:00:00.000Z",
};
const presets: MarkPreset[] = [
  { kind: "highlight", color: "yellow" },
  { kind: "highlight", color: "blue" },
  { kind: "underline", color: "red" },
];

function App() {
  const [annotation, setAnnotation] = useState<VerseAnnotation>(seed);
  const [anchor, setAnchor] = useState<VerseActionAnchorRect | null>(null);
  const [dark, setDark] = useState(false);
  const [footnoteOpen, setFootnoteOpen] = useState(false);
  const [noted, setNoted] = useState(0);
  const verseRef = useRef<HTMLLIElement>(null);
  const marks = selectionMarks([annotation]);
  const quickMarks: VerseQuickMarks = {
    presets,
    marks,
    status: "ready",
    onSignIn: () => {},
    onMark: (preset) => {
      const patch = quickMarkPatch(preset, marks);
      setAnnotation((current) => ({
        ...current,
        ...(patch.highlightColor !== undefined ? { highlight_color: patch.highlightColor } : {}),
        ...(patch.underline !== undefined ? { underline: patch.underline, underline_color: patch.underline ? patch.underlineColor ?? "red" : null } : {}),
        updated_at: new Date().toISOString(),
      }));
    },
  };
  return (
    <main className="mx-auto max-w-3xl p-6 text-foreground">
      <h1 className="my-4 font-serif text-3xl">Ruth 1</h1>
      <div className="mb-6 flex flex-wrap gap-3">
        <button className="rounded border surface-button px-3 py-2" onClick={() => {
          const rect = verseRef.current?.getBoundingClientRect();
          if (rect) setAnchor({ top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height });
        }}>Select verse 7</button>
        <button className="rounded border surface-button px-3 py-2" onClick={() => {
          document.documentElement.dataset.theme = dark ? "light" : "dark";
          setDark(!dark);
        }}>Toggle theme</button>
      </div>
      <ol className="font-serif text-xl leading-9">
        <li id="qa-verse" ref={verseRef} className="mb-6">
          <span className="verse-badge">7</span>
          <VerseMarkedText annotation={annotation}>
            {verseText.split(" ").map((word, index) => <span key={index} data-word-index={index}>{word}{index === 16 ? <button aria-label="Footnote" onClick={() => setFootnoteOpen(!footnoteOpen)}><sup>a</sup></button> : null}{" "}</span>)}
          </VerseMarkedText>
        </li>
        <li><span className="verse-badge">8</span>And Naomi said unto her two daughters in law, Go, return each to her mother’s house.</li>
      </ol>
      {footnoteOpen ? <p role="status">Synthetic footnote opened.</p> : null}
      <output id="saved-state" className="mt-8 block break-all font-mono text-xs">{JSON.stringify({ annotation, noted })}</output>
      <VerseActionBar
        visible={anchor !== null}
        anchorRect={anchor}
        hasSelection={anchor !== null}
        selectionReference="Ruth 1:7"
        selectedText={verseText}
        quickMarks={quickMarks}
        onNote={() => setNoted((count) => count + 1)}
        onResources={() => {}}
        shareHref="#share"
        onClear={() => setAnchor(null)}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
