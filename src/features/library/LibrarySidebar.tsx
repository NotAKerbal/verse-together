"use client";

import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faChevronDown,
  faChevronRight,
  faEllipsis,
  faFileLines,
  faFolder,
  faFolderPlus,
  faFolderTree,
  faHashtag,
  faMagnifyingGlass,
  faPen,
  faPlus,
  faTrashCan,
} from "@fortawesome/free-solid-svg-icons";
import { readStorageJson, writeStorageJson } from "@/lib/clientStorage";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import {
  buildFolderTree,
  folderDescendants,
  folderOptions,
  scriptureCounts,
  searchNotes,
  tagCounts,
  type FolderNode,
  type LibraryFolder,
  type LibraryNote,
} from "./noteLibrary";
import type { NoteFolderActions } from "./useNoteLibrary";
import styles from "./NoteLibrary.module.css";

export type LibraryTab = "folders" | "scripture" | "tags";
export type LibrarySelection = { note: string | null; book: { volume: string; book: string } | null; tag: string | null };

const TABS: { tab: LibraryTab; label: string }[] = [
  { tab: "folders", label: "Folders" },
  { tab: "scripture", label: "Scripture" },
  { tab: "tags", label: "Tags" },
];
const OPEN_FOLDERS_KEY = "vt_library_open_folders_v1";
const NOTE_DRAG_TYPE = "application/x-vt-note";
const FOLDER_DRAG_TYPE = "application/x-vt-folder";

type SidebarProps = {
  notes: LibraryNote[];
  folders: LibraryFolder[];
  actions: NoteFolderActions;
  selection: LibrarySelection;
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  query: string;
  onQuery: (query: string) => void;
  bodyMatches: ReadonlySet<string>;
  onOpenNote: (id: string) => void;
  onOpenBook: (volume: string, book: string) => void;
  onOpenTag: (tag: string) => void;
  onNewNote: (folderId: string | null) => void;
  onProblem: (message: string | null) => void;
  top: ReactNode;
};

function problemText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function dragKind(event: DragEvent): "note" | "folder" | null {
  const types = Array.from(event.dataTransfer.types);
  if (types.includes(NOTE_DRAG_TYPE)) return "note";
  if (types.includes(FOLDER_DRAG_TYPE)) return "folder";
  return null;
}

export default function LibrarySidebar(props: SidebarProps) {
  const { notes, tab, onTab, query, onQuery, bodyMatches, top } = props;
  const searchId = useId();
  const tabsId = useId();
  const results = useMemo(() => (query.trim() ? searchNotes(notes, query, 50, bodyMatches) : null), [notes, query, bodyMatches]);
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.findIndex((entry) => entry.tab === tab);
    const next =
      event.key === "ArrowRight" ? (index + 1) % TABS.length
      : event.key === "ArrowLeft" ? (index + TABS.length - 1) % TABS.length
      : event.key === "Home" ? 0
      : event.key === "End" ? TABS.length - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    onTab(TABS[next].tab);
    document.getElementById(`${tabsId}-${TABS[next].tab}`)?.focus();
  };
  return (
    <aside className={`panel-card ${styles.sidebar}`} aria-label="Library">
      {top}
      <div className={styles.search} role="search">
        <label htmlFor={searchId} className="sr-only">
          Search notes
        </label>
        <FontAwesomeIcon icon={faMagnifyingGlass} className={styles.searchIcon} aria-hidden="true" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.preventDefault();
              onQuery("");
            }
          }}
          placeholder="Search notes"
          autoComplete="off"
          className="soft-input"
        />
      </div>
      {results ? (
        results.length ? (
          <ul className={styles.tree} aria-label="Search results">
            {results.map((note) => (
              <li key={note.id} className={styles.rowWrap}>
                <NoteRow note={note} current={props.selection.note === note.id} onOpen={props.onOpenNote} depth={0} />
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${styles.status} px-2`}>No notes match.</p>
        )
      ) : (
        <>
          <div className={styles.tabs} role="tablist" aria-label="Organize by">
            {TABS.map(({ tab: value, label }) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`${tabsId}-${value}`}
                aria-selected={tab === value}
                aria-controls={`${tabsId}-panel`}
                tabIndex={tab === value ? 0 : -1}
                className={styles.tab}
                onClick={() => onTab(value)}
                onKeyDown={onTabKey}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
            {tab === "folders" ? <FoldersPanel {...props} /> : tab === "scripture" ? <ScripturePanel {...props} /> : <TagsPanel {...props} />}
          </div>
        </>
      )}
    </aside>
  );
}

function NoteRow({ note, current, onOpen, depth }: { note: LibraryNote; current: boolean; onOpen: (id: string) => void; depth: number }) {
  return (
    <button
      type="button"
      className={styles.row}
      style={{ paddingLeft: `${0.5 + depth * 0.9}rem` }}
      aria-current={current ? "page" : undefined}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(NOTE_DRAG_TYPE, note.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => onOpen(note.id)}
    >
      <FontAwesomeIcon icon={faFileLines} className={styles.rowIcon} aria-hidden="true" />
      <span className={styles.rowLabel}>{note.title}</span>
    </button>
  );
}

function useOpenFolders(folders: LibraryFolder[], openNote: LibraryNote | null) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(readStorageJson<string[]>("local", OPEN_FOLDERS_KEY) ?? []));
  const [revealed, setRevealed] = useState<string | null>(null);
  const revealKey = openNote ? `${openNote.id}:${openNote.folderId ?? ""}` : null;
  if (revealKey !== revealed) {
    setRevealed(revealKey);
    if (openNote?.folderId) {
      const parentOf = new Map(folders.map((folder) => [folder.id, folder.parentId]));
      const next = new Set(open);
      let changed = false;
      const seen = new Set<string>();
      for (let id: string | null = openNote.folderId; id && !seen.has(id); id = parentOf.get(id) ?? null) {
        seen.add(id);
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      if (changed) setOpen(next);
    }
  }
  useEffect(() => {
    writeStorageJson("local", OPEN_FOLDERS_KEY, Array.from(open));
  }, [open]);
  const toggle = (id: string, value?: boolean) =>
    setOpen((current) => {
      const next = new Set(current);
      if (value ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });
  return { open, toggle };
}

function FoldersPanel({ notes, folders, actions, selection, onOpenNote, onNewNote, onProblem }: SidebarProps) {
  const tree = useMemo(() => buildFolderTree(folders, notes), [folders, notes]);
  const openNote = notes.find((note) => note.id === selection.note) ?? null;
  const { open, toggle } = useOpenFolders(folders, openNote);
  const [creating, setCreating] = useState(false);
  const [rootDrop, setRootDrop] = useState(false);

  const run = async (work: () => Promise<unknown>, fallback: string) => {
    onProblem(null);
    try {
      await work();
      return true;
    } catch (error) {
      onProblem(problemText(error, fallback));
      return false;
    }
  };

  const dropOn = async (event: DragEvent, folderId: string | null) => {
    const noteId = event.dataTransfer.getData(NOTE_DRAG_TYPE);
    const movedFolder = event.dataTransfer.getData(FOLDER_DRAG_TYPE);
    if (noteId) {
      await run(() => actions.fileNote(noteId, folderId), "The note couldn't be moved.");
      if (folderId) toggle(folderId, true);
    } else if (movedFolder && movedFolder !== folderId) {
      await run(() => actions.moveFolder(movedFolder, folderId), "The folder couldn't be moved.");
    }
  };

  return (
    <div className={styles.tree}>
      <div className={styles.sidebarTop} style={{ paddingTop: "0.35rem" }}>
        <span className={styles.group} style={{ padding: "0 0.35rem" }}>
          Folders
        </span>
        <span className="flex items-center">
          <button type="button" className={styles.iconButton} aria-label="New note" title="New note" onClick={() => onNewNote(null)}>
            <FontAwesomeIcon icon={faPlus} className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="New folder"
            title="New folder"
            aria-expanded={creating}
            onClick={() => setCreating((value) => !value)}
          >
            <FontAwesomeIcon icon={faFolderPlus} className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      </div>
      {creating ? (
        <NameForm
          label="New folder name"
          submitLabel="Create"
          onCancel={() => setCreating(false)}
          onSubmit={async (name) => {
            if (await run(() => actions.createFolder(name, null), "The folder couldn't be created.")) setCreating(false);
          }}
        />
      ) : null}
      <ul aria-label="Folders" className={styles.tree}>
        {tree.roots.map((node) => (
          <FolderItem
            key={node.folder.id}
            node={node}
            depth={0}
            open={open}
            toggle={toggle}
            folders={folders}
            actions={actions}
            selectedNote={selection.note}
            onOpenNote={onOpenNote}
            onNewNote={onNewNote}
            run={run}
            dropOn={dropOn}
          />
        ))}
        <li
          className={styles.rowWrap}
          data-drop={rootDrop ? "true" : undefined}
          onDragOver={(event) => {
            if (!dragKind(event)) return;
            event.preventDefault();
            setRootDrop(true);
          }}
          onDragLeave={() => setRootDrop(false)}
          onDrop={(event) => {
            event.preventDefault();
            setRootDrop(false);
            void dropOn(event, null);
          }}
          style={{ minHeight: tree.unfiled.length ? undefined : "2.25rem" }}
        >
          {tree.unfiled.length ? (
            <ul aria-label="Not in a folder" className="flex w-full flex-col gap-px">
              {tree.unfiled.map((note) => (
                <li key={note.id} className={styles.rowWrap}>
                  <NoteRow note={note} current={selection.note === note.id} onOpen={onOpenNote} depth={0} />
                </li>
              ))}
            </ul>
          ) : notes.length === 0 && folders.length === 0 ? (
            <p className={`${styles.status} px-2`}>No notes yet.</p>
          ) : null}
        </li>
      </ul>
    </div>
  );
}

type FolderItemProps = {
  node: FolderNode;
  depth: number;
  open: Set<string>;
  toggle: (id: string, value?: boolean) => void;
  folders: LibraryFolder[];
  actions: NoteFolderActions;
  selectedNote: string | null;
  onOpenNote: (id: string) => void;
  onNewNote: (folderId: string | null) => void;
  run: (work: () => Promise<unknown>, fallback: string) => Promise<boolean>;
  dropOn: (event: DragEvent, folderId: string | null) => Promise<void>;
};

type FolderMode = "menu" | "rename" | "subfolder" | "move" | "delete" | null;

function FolderItem(props: FolderItemProps) {
  const { node, depth, open, toggle, folders, actions, selectedNote, onOpenNote, onNewNote, run, dropOn } = props;
  const { folder } = node;
  const expanded = open.has(folder.id);
  const [mode, setMode] = useState<FolderMode>(null);
  const [dropping, setDropping] = useState(false);
  const menuId = useId();
  const menuToggle = useRef<HTMLButtonElement>(null);
  const indent = { paddingLeft: `${0.5 + depth * 0.9}rem` };
  const closeMenu = () => {
    setMode(null);
    menuToggle.current?.focus();
  };
  const onMenuKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMenu();
    }
  };
  const moveTargets = useMemo(() => {
    const blocked = folderDescendants(folders, folder.id);
    return folderOptions(folders).filter((option) => !blocked.has(option.id));
  }, [folders, folder.id]);

  return (
    <li>
      <div
        className={styles.rowWrap}
        data-drop={dropping ? "true" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && mode) {
            event.stopPropagation();
            closeMenu();
          }
        }}
        draggable
        onDragStart={(event) => {
          event.stopPropagation();
          event.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(event) => {
          if (!dragKind(event)) return;
          event.preventDefault();
          event.stopPropagation();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDropping(false);
          void dropOn(event, folder.id);
        }}
      >
        <button type="button" className={styles.row} style={indent} aria-expanded={expanded} onClick={() => toggle(folder.id)}>
          <FontAwesomeIcon icon={expanded ? faChevronDown : faChevronRight} className={styles.rowIcon} aria-hidden="true" />
          <FontAwesomeIcon icon={faFolder} className={styles.rowIcon} aria-hidden="true" />
          <span className={styles.rowLabel}>{folder.name}</span>
          <span className={styles.count}>{node.count || null}</span>
        </button>
        <button
          ref={menuToggle}
          type="button"
          className={`${styles.iconButton} ${styles.menuToggle}`}
          aria-label={`${folder.name} options`}
          aria-expanded={mode !== null}
          aria-controls={menuId}
          onClick={() => setMode((current) => (current ? null : "menu"))}
        >
          <FontAwesomeIcon icon={faEllipsis} className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {mode ? (
        <div id={menuId} className={styles.menu} style={{ marginLeft: `${depth * 0.9}rem` }} onKeyDown={onMenuKey}>
          {mode === "menu" ? (
            <>
              <button type="button" className={styles.menuItem} onClick={() => { closeMenu(); toggle(folder.id, true); onNewNote(folder.id); }}>
                <FontAwesomeIcon icon={faPlus} className="h-3 w-3" aria-hidden="true" /> New note here
              </button>
              <button type="button" className={styles.menuItem} onClick={() => setMode("subfolder")}>
                <FontAwesomeIcon icon={faFolderPlus} className="h-3 w-3" aria-hidden="true" /> New folder inside
              </button>
              <button type="button" className={styles.menuItem} onClick={() => setMode("rename")}>
                <FontAwesomeIcon icon={faPen} className="h-3 w-3" aria-hidden="true" /> Rename
              </button>
              <button type="button" className={styles.menuItem} onClick={() => setMode("move")}>
                <FontAwesomeIcon icon={faFolderTree} className="h-3 w-3" aria-hidden="true" /> Move to…
              </button>
              <button type="button" className={styles.menuItem} data-danger="true" onClick={() => setMode("delete")}>
                <FontAwesomeIcon icon={faTrashCan} className="h-3 w-3" aria-hidden="true" /> Delete
              </button>
            </>
          ) : mode === "rename" ? (
            <NameForm
              label={`Rename ${folder.name}`}
              initial={folder.name}
              submitLabel="Save"
              onCancel={closeMenu}
              onSubmit={async (name) => {
                if (await run(() => actions.renameFolder(folder.id, name), "The folder couldn't be renamed.")) closeMenu();
              }}
            />
          ) : mode === "subfolder" ? (
            <NameForm
              label={`New folder inside ${folder.name}`}
              submitLabel="Create"
              onCancel={closeMenu}
              onSubmit={async (name) => {
                if (await run(() => actions.createFolder(name, folder.id), "The folder couldn't be created.")) {
                  closeMenu();
                  toggle(folder.id, true);
                }
              }}
            />
          ) : mode === "move" ? (
            <MoveForm
              label={`Move ${folder.name} to`}
              current={folder.parentId}
              options={moveTargets}
              onCancel={closeMenu}
              onSubmit={async (parentId) => {
                if (await run(() => actions.moveFolder(folder.id, parentId), "The folder couldn't be moved.")) closeMenu();
              }}
            />
          ) : (
            <div className="flex flex-col gap-2 p-2">
              <p className="text-sm">Delete {folder.name}? Its notes and folders move to the top level.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  autoFocus
                  className={styles.primaryButton}
                  onClick={async () => {
                    if (await run(() => actions.deleteFolder(folder.id), "The folder couldn't be deleted.")) closeMenu();
                  }}
                >
                  Delete folder
                </button>
                <button type="button" className={styles.smallButton} onClick={closeMenu}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
      {expanded ? (
        <ul aria-label={folder.name} className="flex flex-col gap-px">
          {node.children.map((child) => (
            <FolderItem key={child.folder.id} {...props} node={child} depth={depth + 1} />
          ))}
          {node.notes.map((note) => (
            <li key={note.id} className={styles.rowWrap}>
              <NoteRow note={note} current={selectedNote === note.id} onOpen={onOpenNote} depth={depth + 1} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function NameForm({
  label,
  initial = "",
  submitLabel,
  onSubmit,
  onCancel,
}: {
  label: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <form
      className={styles.inlineForm}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        await onSubmit(name);
        setBusy(false);
      }}
    >
      <input
        ref={input}
        aria-label={label}
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        className="soft-input"
      />
      <button type="submit" className={styles.primaryButton} disabled={!name.trim() || busy}>
        {submitLabel}
      </button>
    </form>
  );
}

function MoveForm({
  label,
  current,
  options,
  onSubmit,
  onCancel,
}: {
  label: string;
  current: string | null;
  options: { id: string; name: string; depth: number }[];
  onSubmit: (parentId: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const [target, setTarget] = useState(current ?? "");
  return (
    <form
      className={styles.inlineForm}
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(target || null);
      }}
    >
      <select
        aria-label={label}
        value={target}
        onChange={(event) => setTarget(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        className="soft-input"
        autoFocus
      >
        <option value="">Top level</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {`${"  ".repeat(option.depth)}${option.name}`}
          </option>
        ))}
      </select>
      <button type="submit" className={styles.primaryButton}>
        Move
      </button>
    </form>
  );
}

function ScripturePanel({ notes, selection, onOpenBook }: SidebarProps) {
  const volumes = useMemo(() => scriptureCounts(notes, scriptureCatalog), [notes]);
  if (!volumes.length) return <p className={`${styles.status} px-2 pt-2`}>Notes that link to a verse show up here.</p>;
  return (
    <div className={styles.tree}>
      {volumes.map((volume) => (
        <div key={volume.volume} role="group" aria-label={volume.title}>
          <div className={styles.group}>{volume.title}</div>
          {volume.books.map((book) => {
            const current = selection.book?.volume === book.volume && selection.book.book === book.book;
            return (
              <div key={book.book} className={styles.rowWrap}>
                <button
                  type="button"
                  className={styles.row}
                  aria-current={current ? "page" : undefined}
                  onClick={() => onOpenBook(book.volume, book.book)}
                >
                  <span className={styles.rowLabel}>{book.title}</span>
                  <span className={styles.count}>{book.count}</span>
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function TagsPanel({ notes, selection, onOpenTag }: SidebarProps) {
  const tags = useMemo(() => tagCounts(notes), [notes]);
  if (!tags.length) return <p className={`${styles.status} px-2 pt-2`}>Type #tag in a note to tag it.</p>;
  return (
    <div className={styles.tree}>
      {tags.map(({ tag, count }) => (
        <div key={tag} className={styles.rowWrap}>
          <button type="button" className={styles.row} aria-current={selection.tag === tag ? "page" : undefined} onClick={() => onOpenTag(tag)}>
            <FontAwesomeIcon icon={faHashtag} className={styles.rowIcon} aria-hidden="true" />
            <span className={styles.rowLabel}>{tag}</span>
            <span className={styles.count}>{count}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
