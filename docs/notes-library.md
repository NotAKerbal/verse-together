# Notes Library

The Library at `/notes/library` is a second view of the Journal's notes, for organizing them. The Journal at
`/notes` stays the front door: a Journal | Library switch sits at the top of the Journal's calendar panel (on
phones, in the top row) and at the top of the Library's sidebar. The main navigation's Journal link opens
whichever of the two was shown last (`src/lib/notesNavigation.ts`, stored in `vt_notes_view_v1`).

Notes in the Library are the same journal entries the Journal shows. Entries that only log a reading, with no
text, stay in the Journal and are left out of the Library.

## Layout

- **Sidebar**: a search box, then three tabs. Search matches titles, tags and the start of each note at once, and
  the whole text of each note a moment later (the Journal's search when signed in, the device's notes when signed
  out).
  - **Folders**: a tree of folders with their notes, and the notes not in a folder below it. New note and New
    folder sit beside the heading; each folder's options button offers New note here, New folder inside, Rename,
    Move to… and Delete. Notes and folders can also be dragged onto a folder, or onto the notes below the tree to
    take a note out of its folder. Deleting a folder moves its notes and folders up to the top level. Which
    folders are open is remembered on the device.
  - **Scripture**: every book that a note links to, grouped by volume, with the number of notes. Choosing a book
    lists its notes by chapter and verse.
  - **Tags**: every tag with its number of notes. Choosing one lists those notes.
- **Main pane**: the open note in the Journal's editor (`JournalNoteEditor`), with a Folder picker above it; or a
  book's or tag's notes; or, with nothing chosen, the most recently changed notes and New note.
- **Links panel** (beside the note on desktop, under it on phones, only when there is something to show):
  - **Verses** the note links to, and its reading source when that is scripture. Each opens the reader.
  - **Links to**: the notes it names with `[[Title]]`. A title that matches no note offers to create it.
  - **Linked from**: the notes that name it with `[[Title]]`.
- **⌘K / Ctrl+K** opens a quick switcher: type to find a note by title, text or tag, or create a note with the
  typed title.

On phones the Library is one screen at a time: the sidebar, then a note, book or tag with a Back button.

The selected note, book or tag is in the URL (`?note=<id>`, `?book=<volume>/<book>`, `?tag=<tag>`), so Back and
Forward move between them and a link to one opens it.

## Links, tags and verses in a note

`shared/noteLinks.ts` reads them from a note's Markdown, with code and escapes found by `convex/noteMarkdown.ts`; the backend and the device use the same code.

- `[[Title]]` or `[[Title|shown text]]` names another note. A link matches a note's whole first line (its title
  before it is shortened to 120 characters), without regard to case, spacing or `*_\`~`, or else exactly the
  shortened title shown in lists; when two notes match, the most recently changed one is used. In the Library's editor a `[[link]]` is
  styled as a link (its brackets hidden away from the caret), Ctrl-click or ⌘-click opens it, and typing `[[`
  suggests note titles. Opening a title that matches no note creates one with that title as its heading, in the
  same folder as the note it was opened from. The Journal's editor leaves `[[ ]]` as plain text.
- `#tag` anywhere in the text tags the note: letters, digits, `_`, `-` and `/`, with at least one letter, compared
  in lower case. Tags stored on the note (`insightDrafts.tags`) count too. Headings (`# Title`) and link anchors
  (`#v-4`) are not tags.
- Verse links are the Markdown links to `/browse/<volume>/<book>/<chapter>`, with or without `#v-<verse>`, that
  the reader inserts when a passage is added to a note; the label's verse list (`John 1:4–5`, `D&C 88:6, 8–9`)
  gives the range. A scripture reading source counts as a link to its chapter or verses.

Code spans and fenced code blocks, including fences inside quotes, are skipped for all three.

## Data

- **Signed in**: notes come from `insights:listMyDrafts`, folders and filings from `noteFolders:getWorkspace`
  and its mutations, and each note's links, tags and verses from `noteLibrary:listMyNoteIndex`. That query reads
  only the signed-in owner's notes and returns nothing when signed out; older block notes are read through their
  Markdown projection. It is paginated, starting with 25 notes per page (the Library loads every page in turn and shows what it has
  meanwhile), which keeps each request's reads small; reactive page ranges can grow, and older block notes still
  read all their blocks. Until every page has loaded, a `[[link]]` that matches no note, the links panel's Create
  this note, and the quick switcher's Create wait, so a note whose full title isn't loaded yet is never
  duplicated. It sends a note's full first line only when it is 1,000 characters
  or fewer (longer lines can't be link targets), and a page stops adding links, tags and verses past about 8 MB. The folder import added an optional `kind` to `deviceStudyImports`; no other table changed.
- **Signed out**: folders are kept in the device notebook (`vt_device_study_v1`) as `folders`, and each device note
  has a `folder_id`. Folder names are unique, without regard to case, as on the backend. Links, tags and verses
  are worked out on the device.
- **Signing in** imports device notes as before (`docs/device-study.md`). The sync's first reservation of the device's study (`reserveAll`) also reserves its unowned folders for the account, and a note claimed later brings its folder's whole tree with it; a tree holding another account's folder or note stays for that account (`docs/unified-journal-entries.md`). Sync also retries while folders or filings are still waiting. The Library's index treats backslash-escaped characters as plain text: escaped brackets, backticks and `#` in migrated text don't make links, verses, tags or code, an escaped character still ends a tag, and an escaped character inside a link's label or address is read unescaped. To find code and escapes it parses the note with the same CommonMark parser the editor uses (`@lezer/markdown`, in `convex/noteMarkdown.ts`, since `shared/` stays free of packages), blanks fenced, indented and inline code, and masks each escape, keeping every character's position (`maskWithSyntax` in `shared/noteLinks.ts`). It then takes link text from the original note and unescapes it. Escapes are masked by one scan outside code (`maskEscapes`), so escapes inside raw HTML, comments and link titles count too. The index's parser leaves out link, image, emphasis and hard-break parsing, which keeps a 200,000-character note dense with links, brackets or spaces to about a tenth of a second (the full parser can take seconds on text with many `]` or long runs of spaces). Code spans take precedence over links and emphasis in CommonMark; the one place a link changes code is a backtick inside an inline link's address or title, so each paragraph or heading of up to 8,000 characters that has both `](` and a backtick is read again as inline text with links included (`parseInline`, with quote markers blanked, so its lines keep the block reading they have in place), which is the editor's reading. A longer single paragraph with a backtick inside a link title can still differ from the editor; that's a known limitation. A note with no backtick, `~~~`, tab or line indented four spaces (counting after quote and list markers) can't hold code and skips parsing. `tests/noteLinks.test.ts` checks the index against the editor's full parser on tricky cases. Each page of `listMyNoteIndex` has a parse budget of 1,000,000 characters of notes that need parsing, and a separate budget for re-reading paragraphs with links (each counts 25 times its length, up to 1,000,000), so re-reading can't crowd a note out of the page; a paragraph past its budget keeps the quicker reading. A note past the budget keeps only its stored source and tags in that page, without the links, tags and verses written in its text, rather than a guess; that takes a page averaging over 40,000 characters of code-bearing text per note. Links and tags stop at 500 per note while being read, as before. The editor masks its visible text the same way from its own syntax tree, only as far as that tree has been parsed, and redraws when parsing moves on, and it finds `[[links]]` with the same parser (`wikiLinkMatches`), so code, escapes, aliases and Ctrl-click targets agree with the index. As each note is acknowledged, its folder's
  name is kept with the note's account id (`folder_imports`). After the notes, verse annotations and guide
  highlights, the device's folders (parents before children, up to 100 at a time) and those filings (up to 200)
  go to `noteFolders:importDeviceFolders`. It refuses the batch if the signed-in account isn't the one the device
  records were claimed for, reuses an account folder with the same name, never overwrites a filing the account
  already has, and returns the folders and filings it handled with the account folder each device folder became.
  - Only what it handled leaves the device. A confirmed folder stays on the device, marked `uploaded` and not sent
    again, while any note (a guest's or any account's) or child folder still points to it, so it keeps its account
    id for later filings and keeps another account from claiming the notes filed in it. A folder stays while one of its child folders is still waiting, and
    a folder is confirmed only once its parent exists in the account, so nesting survives batches and the
    account's 200-folder limit. A folder or filing that can't be placed yet doesn't hold up the rest; anything
    left shows the usual "still saved on this device" message with Try sync again.
  - The device keeps each folder's account id, and filings keep their folder's account id, so later batches find
    them even if the account folder was renamed meanwhile. The server also records which account folder each
    device folder became, in the same transaction, as a `deviceStudyImports` receipt with `kind: "folder"`,
    so a retry after a lost response finds the same folder rather than matching by name. Applied nesting and
    filings get `"nesting"` and `"filing"` receipts, so a retry never undoes a later move to the top level. Note,
    annotation and highlight imports keep using receipts without a `kind`, and the two never stand in for each
    other. Filings name their
    device folder and wait for it instead of matching another folder by name; only filings saved before this
    match by name. An account id that isn't the caller's own folder is never used; a filing whose account folder
    was deleted is dropped.

Creating a note in the Library doesn't open the reader's notes panel (`createJournalNote`'s `revealPanel: false`).

## Known limits

As of 2026-12-04:

- A link whose text reads differently as a heading, such as `[[1. Faith]]` (headings drop a leading list number),
  opens the note it created, titled `Faith`; if no note matches the link exactly, an existing note titled `Faith`
  opens instead.
- Each note indexes at most 500 links, tags and verses.
- The note list the Library shares with the Journal (`insights:listMyDrafts`) still reads every note in one
  query, so a notebook large enough to reach Convex's per-query read limits affects the Journal as well.
- A first line longer than 1,000 characters can't be a link target, even if it is shorter once its spaces are
  collapsed.
- A link with no words, such as `[[>]]`, still offers to create a note; it is saved as "Untitled note", so the
  link can create another one later.
- Code fenced inside a list item's continuation text, rather than right after the list marker, can be indexed as
  links and tags, and can hide links after the list.

## Not built yet

As of 2026-12-04: tabs for several open notes, a graph of notes and verses, an outline of the note's headings,
typing a plain reference such as `John 1:4` to embed the verse, renaming a note's `[[links]]` when its title
changes, and the Library in the mobile and desktop apps.
