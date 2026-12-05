"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronLeft, faPlus } from "@fortawesome/free-solid-svg-icons";
import AccountControl from "@/components/AccountControl";
import { readStorageValue, writeStorageValue } from "@/lib/clientStorage";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import { useInsightBuilder } from "../insights/InsightBuilderProvider";
import JournalNoteEditor from "../notes/JournalNoteEditor";
import DeviceSyncStatus from "../notes/DeviceSyncStatus";
import { preloadMarkdownEditor } from "../notes/LazyMarkdownEditor";
import { localDateKey } from "../notes/journal";
import { useBelowLg } from "../notes/useBelowLg";
import { WikiLinkContext, type WikiLinkHandlers } from "../notes/wikiLinkEditor";
import { wikiTitleKey } from "../../../shared/noteLinks";
import JournalLibrarySwitch from "./JournalLibrarySwitch";
import LibraryLinksPanel, { hasLinks } from "./LibraryLinksPanel";
import LibrarySidebar, { type LibrarySelection, type LibraryTab } from "./LibrarySidebar";
import QuickSwitcher from "./QuickSwitcher";
import { bookIndex, byRecent, folderOptions, notesWithTag, resolveWikiLink, titledCreationStep, verseLabel, wikiCompletions, type LibraryNote } from "./noteLibrary";
import { useLibraryBodySearch, useNoteLibrary } from "./useNoteLibrary";
import styles from "./NoteLibrary.module.css";

const TAB_KEY = "vt_library_tab_v1";
const RECENT_LIMIT = 12;


function readSelection(params: URLSearchParams): LibrarySelection {
  const book = params.get("book")?.split("/") ?? [];
  return {
    note: params.get("note") || null,
    book: book.length === 2 && book[0] && book[1] ? { volume: book[0], book: book[1] } : null,
    tag: params.get("tag") || null,
  };
}

function selectionQuery(selection: Partial<LibrarySelection>): string {
  const params = new URLSearchParams();
  if (selection.note) params.set("note", selection.note);
  else if (selection.book) params.set("book", `${selection.book.volume}/${selection.book.book}`);
  else if (selection.tag) params.set("tag", selection.tag);
  return params.toString();
}

function storedTab(): LibraryTab {
  const value = readStorageValue("local", TAB_KEY);
  return value === "scripture" || value === "tags" ? value : "folders";
}

function problemText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function NoteLibrary() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selection = useMemo(() => readSelection(new URLSearchParams(params.toString())), [params]);
  const belowLg = useBelowLg();
  const { notes, folders, actions, loading, disconnected, indexComplete, storageError } = useNoteLibrary();
  const { activeDraftId, activeNote, switchDraft, createJournalNote, journalOutbox } = useInsightBuilder();
  const [tab, setTabState] = useState<LibraryTab>(storedTab);
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [switcher, setSwitcher] = useState(false);
  const bodySearch = useLibraryBodySearch(query);

  useEffect(() => {
    void preloadMarkdownEditor().catch(() => {});
  }, []);
  const setTab = useCallback((next: LibraryTab) => {
    setTabState(next);
    writeStorageValue("local", TAB_KEY, next);
  }, []);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const selectionKey = selection.book ? "scripture" : selection.tag ? "tags" : null;
  if (selectionKey !== shownFor) {
    setShownFor(selectionKey);
    if (selectionKey && tab !== selectionKey) setTabState(selectionKey);
  }

  const go = useCallback(
    (next: Partial<LibrarySelection>, replace = false) => {
      const query = selectionQuery(next);
      const href = query ? `${pathname}?${query}` : pathname;
      if (replace) router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [pathname, router]
  );

  const openNote = useCallback((id: string) => go({ note: id }), [go]);
  const current = useMemo(() => notes?.find((note) => note.id === selection.note) ?? null, [notes, selection.note]);

  useEffect(() => {
    if (!current || activeDraftId === current.id) return;
    switchDraft(current.id).catch(() => setProblem("This note couldn't be opened."));
  }, [current, activeDraftId, switchDraft]);

  const currentRef = useRef(current);
  const notesRef = useRef(notes);
  useEffect(() => {
    currentRef.current = current;
    notesRef.current = notes;
  }, [current, notes]);

  const newNote = useCallback(
    async (folderId: string | null, body?: string): Promise<string | null> => {
      setProblem(null);
      try {
        const id = await createJournalNote({ journalDate: localDateKey(), source: null, revealPanel: false });
        if (!id) return null;
        if (body) journalOutbox.edit(id, body, 0);
        go({ note: id });
        if (folderId) {
          await actions.fileNote(id, folderId).catch((error: unknown) => {
            setProblem(problemText(error, "The note was created, but it couldn't be put in that folder."));
          });
        }
        return id;
      } catch (error) {
        setProblem(problemText(error, "The note couldn't be created."));
        return null;
      }
    },
    [createJournalNote, actions, journalOutbox, go]
  );

  const titledNotes = useRef(new Map<string, { id: string | null; at: number }>());
  const createTitled = useCallback(
    async (title: string) => {
      const key = wikiTitleKey(title);
      const step = titledCreationStep(titledNotes.current.get(key), notesRef.current ?? [], Date.now());
      if (step.kind === "wait") return;
      if (step.kind === "open") {
        openNote(step.id);
        return;
      }
      titledNotes.current.delete(key);
      titledNotes.current.set(key, { id: null, at: Date.now() });
      const id = await newNote(currentRef.current?.folderId ?? null, `# ${title}\n\n`);
      if (id) titledNotes.current.set(key, { id, at: Date.now() });
      else titledNotes.current.delete(key);
    },
    [newNote, openNote]
  );

  const indexCompleteRef = useRef(indexComplete);
  useEffect(() => {
    indexCompleteRef.current = indexComplete;
  }, [indexComplete]);

  const [loadingNotice, setLoadingNotice] = useState(false);
  if (loadingNotice && indexComplete) setLoadingNotice(false);

  const openTitle = useCallback(
    (title: string) => {
      const target = resolveWikiLink(notesRef.current ?? [], title);
      if (target) {
        setLoadingNotice(false);
        openNote(target.id);
      } else if (!indexCompleteRef.current) setLoadingNotice(true);
      else void createTitled(title);
    },
    [openNote, createTitled]
  );

  const wikiLinks = useMemo<WikiLinkHandlers>(
    () => ({ titles: () => wikiCompletions(notesRef.current ?? []), open: openTitle }),
    [openTitle]
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSwitcher(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hasSelection = !!(selection.note || selection.book || selection.tag);
  const showLinks = !!current && !!notes && hasLinks(notes, current);
  const back = belowLg ? (
    <button type="button" className={styles.iconButton} aria-label="Back to Library" title="Back to Library" onClick={() => go({})}>
      <FontAwesomeIcon icon={faChevronLeft} className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  ) : null;

  let main: ReactNode;
  if (disconnected) {
    main = back ? <div className={styles.mainHeader}>{back}</div> : null;
  } else if (loading || !notes || !folders) {
    main = (
      <>
        {back ? <div className={styles.mainHeader}>{back}</div> : null}
        <p role="status" className={styles.status}>Loading notes…</p>
      </>
    );
  } else if (selection.note) {
    const document = activeNote && activeNote.id === selection.note ? activeNote : null;
    main = !current ? (
      <>
        <div className={styles.mainHeader}>{back}</div>
        <p role="alert" className={styles.status}>This note couldn&apos;t be opened here.</p>
      </>
    ) : document ? (
      <WikiLinkContext.Provider value={wikiLinks}>
        <JournalNoteEditor
          key={document.id}
          note={document}
          onClose={() => go({})}
          onDeleted={(deletedId) => {
            for (const [key, entry] of titledNotes.current) if (entry.id === deletedId) titledNotes.current.delete(key);
            go({}, true);
          }}
          heading={
            <div className={styles.noteHeading}>
              {back}
              <label className="flex items-center gap-2">
                <span>Folder</span>
                <select
                  value={current.folderId ?? ""}
                  onChange={async (event) => {
                    setProblem(null);
                    try {
                      await actions.fileNote(current.id, event.target.value || null);
                    } catch (error) {
                      setProblem(problemText(error, "The note couldn't be moved."));
                    }
                  }}
                  className="soft-input"
                >
                  <option value="">None</option>
                  {folderOptions(folders).map((option) => (
                    <option key={option.id} value={option.id}>
                      {`${" ".repeat(option.depth)}${option.name}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          }
        />
      </WikiLinkContext.Provider>
    ) : (
      <>
        {back ? <div className={styles.mainHeader}>{back}</div> : null}
        <p role="status" className={styles.status}>Loading note…</p>
      </>
    );
  } else if (selection.book) {
    const { volume, book } = selection.book;
    const title = scriptureCatalog.getBook(volume, book)?.title ?? book;
    const chapters = bookIndex(notes, volume, book);
    main = (
      <>
        <div className={styles.mainHeader}>
          <div className="flex items-center gap-2">
            {back}
            <h2 className={styles.mainTitle}>{title}</h2>
          </div>
        </div>
        {chapters.length ? (
          chapters.map(({ chapter, rows }) => (
            <section key={chapter} aria-label={`${title} ${chapter}`}>
              <h3 className={styles.chapterHeading}>
                {scriptureCatalog.getBook(volume, book)?.chapterDelineation === "Section" ? "Section" : "Chapter"} {chapter}
              </h3>
              <div className={styles.list}>
                {rows.map(({ note, ref }) => (
                  <button
                    key={`${note.id}|${ref.verseStart}|${ref.verseEnd}`}
                    type="button"
                    className={styles.result}
                    data-with-ref=""
                    onClick={() => openNote(note.id)}
                  >
                    <span className={styles.ref}>{verseLabel(ref)}</span>
                    <span className="min-w-0">
                      <span className={`${styles.resultTitle} block`}>{note.title}</span>
                      {note.excerpt ? <span className={`${styles.resultExcerpt} block`}>{note.excerpt}</span> : null}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))
        ) : (
          <p className={styles.status}>No notes link to {title} yet.</p>
        )}
      </>
    );
  } else if (selection.tag) {
    const tagged = notesWithTag(notes, selection.tag);
    main = (
      <>
        <div className={styles.mainHeader}>
          <div className="flex items-center gap-2">
            {back}
            <h2 className={styles.mainTitle}>#{selection.tag}</h2>
          </div>
        </div>
        <NoteList notes={tagged} onOpen={openNote} empty={`No notes are tagged #${selection.tag}.`} />
      </>
    );
  } else {
    main = (
      <>
        <div className={styles.mainHeader}>
          <h2 className={styles.mainTitle}>Recent</h2>
          <button type="button" className={styles.primaryButton} onClick={() => void newNote(null)}>
            <FontAwesomeIcon icon={faPlus} className="h-3 w-3" aria-hidden="true" /> New note
          </button>
        </div>
        <NoteList notes={[...notes].sort(byRecent).slice(0, RECENT_LIMIT)} onOpen={openNote} empty="Your notes will show up here." />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Library</h1>
      <div className={`flex items-center justify-between gap-3 lg:hidden ${hasSelection ? "hidden" : ""}`}>
        <JournalLibrarySwitch current="library" />
        <div className="sm:hidden">
          <AccountControl variant="page" />
        </div>
      </div>
      <DeviceSyncStatus />
      {storageError ? <p role="alert" className={styles.problem}>{storageError}</p> : null}
      {problem ? <p role="alert" className={styles.problem}>{problem}</p> : null}
      {loadingNotice ? (
        <p role="status" className={styles.status}>
          Your notes are still loading. Try that link again in a moment.
        </p>
      ) : null}
      {disconnected ? (
        <p role="alert" className={styles.problem}>
          You&apos;re signed in, but your notes couldn&apos;t be reached. Check your connection and reload, or sign out and back in.
        </p>
      ) : null}
      <div
        className={styles.library}
        data-links={showLinks && belowLg === false ? "" : undefined}
        data-stage={hasSelection ? "main" : "nav"}
      >
        {notes && folders ? (
          <LibrarySidebar
            notes={notes}
            folders={folders}
            actions={actions}
            selection={selection}
            tab={tab}
            onTab={setTab}
            query={query}
            onQuery={setQuery}
            bodyMatches={bodySearch.matches}
            onOpenNote={openNote}
            onOpenBook={(volume, book) => go({ book: { volume, book } })}
            onOpenTag={(tag) => go({ tag })}
            onNewNote={(folderId) => void newNote(folderId)}
            onProblem={setProblem}
            top={<div className={`${styles.sidebarTop} ${styles.desktopOnly}`}><JournalLibrarySwitch current="library" /></div>}
          />
        ) : (
          <div className={`panel-card ${styles.sidebar}`}>
            {disconnected ? null : <p role="status" className={styles.status}>Loading notes…</p>}
          </div>
        )}
        <section className={`panel-card ${styles.main}`} aria-label={current ? current.title : "Notes"}>
          {main}
          {belowLg && showLinks && current && notes ? (
            <LibraryLinksPanel notes={notes} note={current} canCreate={indexComplete} onOpenNote={openNote} onOpenTitle={openTitle} />
          ) : null}
        </section>
        {belowLg === false && showLinks && current && notes ? (
          <LibraryLinksPanel notes={notes} note={current} canCreate={indexComplete} onOpenNote={openNote} onOpenTitle={openTitle} />
        ) : null}
      </div>
      {switcher && notes ? (
        <QuickSwitcher
          notes={notes}
          onOpenNote={openNote}
          canCreate={indexComplete}
          onCreate={(title) => void createTitled(title)}
          onClose={() => setSwitcher(false)}
        />
      ) : null}
    </div>
  );
}

function NoteList({ notes, onOpen, empty }: { notes: LibraryNote[]; onOpen: (id: string) => void; empty: string }) {
  if (!notes.length) return <p className={styles.status}>{empty}</p>;
  return (
    <div className={styles.list}>
      {notes.map((note) => (
        <button key={note.id} type="button" className={styles.result} onClick={() => onOpen(note.id)}>
          <span className={styles.resultTitle}>{note.title}</span>
          {note.excerpt ? <span className={styles.resultExcerpt}>{note.excerpt}</span> : null}
        </button>
      ))}
    </div>
  );
}
