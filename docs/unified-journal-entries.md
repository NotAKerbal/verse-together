# Unified journal entries

A journal entry can hold note text, reading, or both. It is one `insightDrafts` row: reading is an optional
`readingAt` on that row, logged for the entry's `source`. Each entry is one card and one count in the journal.
The navigation label for `/notes` is now Journal.

## Provenance

This combines two efforts on the same base (`10c1936`):

- **Unified notes and reading** (thread branch `t3/unify-notes-and-reading-log`, never pushed). Its source was
  recovered read-only from a ready preview deployment's source archive, and only code, tests and config were taken
  from it. This branch adopts its data model, its Convex functions (`createJournalEntry`, `openReadingEntry`,
  `setJournalReading`), its reading chip, unified counting and lazily opening older readings, and the Journal labels.
  Its document also described preview deployments, local Clerk runs and OAuth changes. Those notes concern that
  thread's environments, are not repeated here, and none of its verification results are claimed for this branch.
- **Mobile Log** (`a481bce`, this branch) and current `dev` (`4d7e404`). This branch keeps the approved phone sheet:
  one fixed compact header row, one scroll, 44px controls, 16px inputs, keyboard and visual-viewport handling, and
  opening straight into a blank note. From dev it keeps note deletion with the outbox, empty-day simplification,
  selection and account changes, and the removal of the legacy assistant.

## Behavior

**Log** (reader header and Come, Follow Me header) opens the Log panel at once. Phones get the bottom sheet and
desktop the nonmodal right panel, with the reader keeping room beside it. If an unsaved entry already holds
something, Log shows it. Otherwise, if today already has an entry for this page, Log reopens that entry. Otherwise it
starts a new one. Opening alone stores nothing. The new entry starts with:

- a reading chip naming the chapter the header shows (`logOptions[0]`), passed explicitly so it is right while the
  chapter text is still loading;
- the Markdown editor, open and ready to type (there is no "Add a note…" step);
- the day, shown in the header line. The chip edits the day of an entry that logs reading; a note-only entry keeps
  the day it was started on (today in the reader, the selected day on the Journal page).

There is no Save button for writing. Once the entry has note text, it saves automatically after 800 ms without edits.
The first save creates the entry; from then on it is an ordinary saved note (below). A reading-only entry still needs
**Log reading**, which is the only button the unsaved entry shows apart from **Try again** and **Save as new entry**
after a problem.

- Removing the chip makes a note-only entry, still linked to the chapter. Leaving the writer empty makes a
  reading-only entry. An entry with neither can't be saved.
- The chip edits the passage or guide, the whole chapter or a verse range, and the day.
- **New entry** in the panel header starts a new unsaved entry, linked to the page and without reading.
- The panel lists other notes on the chapter in view, collapsed under "N notes on <chapter>" (or "N more on…" when
  the open note is one of them). It includes notes linked to the chapter and notes that cite its verses, and choosing
  one opens it in the panel. Reading-only entries are left out.
- The expand button opens the Journal calendar.
- The panel shows no chapter-completion card (no **Mark chapter as read** there). Chapter completion and plans
  stay separate from an entry's reading, so editing or deleting an entry never changes them; chapter progress and
  its server functions are unchanged, and plans still mark their steps read.
- The unsaved entry lives in `InsightBuilderProvider`. Closing the sheet or panel keeps its text, and autosave
  continues. Unloading with changes that have not saved asks first. It is cleared when the account changes. While
  untouched it follows the chapter in view (desktop navigation with the panel open). Once it has text or a chosen
  reading it stays as it is.
- The editor is loaded on demand. The panel and the Journal page preload it, and until it has loaded a plain text
  box stands in with the same text, so nothing typed in the meantime is lost.

### From unsaved entry to saved note

The unsaved entry and a saved note are one component (`JournalNoteEditor`, with `note={null}` for the unsaved entry),
so the editor stays mounted, with its caret, when the entry is first saved:

- `createJournalEntry` returns the entry's `markdownRevision`. When a save lands and the draft differs from what was
  sent only in its text, the draft store hands the entry over (`promote`): the outbox adopts it at that revision,
  with any text typed during the save queued as an ordinary edit (`JournalOutbox.adopt`); the provider keeps the
  editor's React key (the draft's request id) for it; and the draft starts again, empty. The save state reads
  `promoted`.
- The handoff happens only while the unsaved entry is visible and nothing has been chosen or closed since the save
  started (below). Otherwise the entry is saved but stays the unsaved entry, still holding its text, as before the
  handoff existed; it is handed over at its next save from a visible editor.
- Until `getDraft` loads the new note, the provider shows it from what was sent, so the panel never flashes
  "Loading note…".
- If the reading, source or day changed during the save, nothing is handed over: the next autosave sends the whole
  draft again under the same request id.
- On the Journal page, a day's **New note** shows the unsaved entry under the day. Once it is saved it stays there as
  the saved note until **Close**, until another note or day is chosen (Back and Forward included), or until it stops
  being the active note (deleted, say). A manual save (**Log reading**, **Try again**) that lands after its editor
  has gone changes nothing on screen. Closing it while it still has unsaved text keeps that text in the unsaved entry,
  still saving. **New note** from the rail beside an open note closes that note first, so the new entry is written in
  the day view and stays in place when it is first saved.
- Two things decide whether a save may change what is on screen, both kept in the provider:
  - **Visible**: an editor showing the unsaved entry is mounted (`registerDraftEditor`, on mount, until unmount).
  - **Navigation**: a count that every choice, close and navigation bumps when it is requested (`markNavigation`):
    choosing another note anywhere (`switchDraft`, `openBuilder`, a reader's verse marker or reading, the panel's
    chapter list, a Journal card or search result), Log, New entry (`startEntry`), closing the panel or sheet,
    leaving the Log view, and on the Journal page every action (a day, the calendar, closing a note, New note, a
    search, closing the composer) as well as every view change history makes (Back or Forward).
  - Each save records the count when it starts; a manual save waiting behind an autosave keeps the count from when
    it was asked for. It hands the entry over, activates it or runs its editor's `onSaved`
    only if the entry is still visible and the count hasn't changed since. Otherwise an autosave stays an autosaved
    draft with its text, handed over at its next save, and a manual save changes nothing on screen.
  - Opening an older reading bumps the count itself, then goes ahead after the server answers only if the count is
    unchanged and the page is still there, so the latest choice wins. A failed `switchDraft` shows an error only while
    its choice is still current.
- If a note becomes published or archived (in another window) while it has unsaved changes here, it shows its stored
  text with one notice offering **Copy my text** or **Discard my changes** (not a conflict's **Save mine over it**). If
  the clipboard refuses, the unsaved text appears in a box to select and copy.
- If a note is deleted (in another window or tab) before typed changes to it were saved, the panel and the Journal
  page say so and offer **Keep as a new entry**, which moves that text into the unsaved entry, or **Discard**
  (`UnsavedNoteRecovery`).

### Saving rules

- Automatic saves keep the same request id. A failed save stops automatic retries, keeps the text, and offers
  **Try again**; conflicts require an explicit choice. These rules also apply to device-only notes, including
  protection against edits from another tab.
- One request id lasts for the whole unsaved entry, so every retry names the same entry. A retry made after editing
  replaces the entry's content only while nothing has touched the entry since; it never overwrites later edits.
  Replacing the text bumps the entry's revision (`entryRequestRevision` records the one the request left), so an
  editor opened on the earlier text, in another window, gets a revision conflict instead of saving over the
  retry. Repeating the same request, or changing only its reading or day, keeps the revision.
- The save lives in the provider (`EntryDraftStore` in `useEntryDraftStore.ts`), not in the editor. One save runs at
  a time. A manual save (**Log reading**, **Try again**) makes the entry read-only while it runs. A manual save
  requested during autosave waits, then saves the latest text to the same entry. If the draft's reading or day
  changed meanwhile, the entry is saved and the changes stay in the draft under a new request id, with a notice
  offering **Save as new entry** or **Open saved entry**.
- If the entry was edited elsewhere (another window) after an earlier attempt landed and this retry brings other
  content, the server refuses it (below). The editor says the entry was changed in another window, keeps the
  text under a new request id, and offers **Save as new entry** or **Open saved entry**. A failed save whose result
  is unknown keeps its request id and offers **Try again**. No server error text is shown.

### Adding passages

- **Add to note** in the selection menu adds the selection to the note it names: the unsaved entry whenever the panel
  shows it (the Log view, or any view with no active note) and it has text, otherwise the active note. The panel,
  the action's label and the write all use that one rule. A passage that starts the entry while no editor shows
  it (none is mounted) also links it to the page in view and today, in the same update. An entry already in progress, or one open in
  Log (whose chip shows the reading Log set), keeps its own source, reading and day.
- A published or archived note takes no passages; the action says to open another note. Its description names that note. With neither, the action reads
  **New note** and starts one holding the passage. The passage is added followed by a blank line, and the panel
  opens with that note's editor focused at its end, ready for a thought about the passage (a plain text box standing
  in while the editor loads takes the same focus). A signed-in note that is open is extended through the outbox:
  from the outbox's confirmed copy while that is at least as new as the loaded note (a passage just added may not
  have reached `getDraft` yet), otherwise from the loaded note. One that isn't loaded is extended on the server, with
  `addBlock`'s `blankLineAfter` so the blank line is kept there too. The focus request names its note (or the unsaved entry), so no
  other editor takes it.
- In the scripture reader and the Come, Follow Me scripture pane, **Annotate → Write a note** does the same: it adds
  the selected verses to the journal note. A verse that already has an older verse note offers **Edit your note**
  instead, which opens that note's own editor as before. While the passage is being added the action reads
  **Adding…**, and a failure is shown in the Annotate panel. Notes on a study guide's own text are unchanged.

## Search

The Journal page has a search box and, once notes come from more than one place, a filter by book or source
(each book of scripture, Come, Follow Me, other pages, and personal notes). A search or a filter replaces the day
view with a list of matching notes, newest first; choosing one opens it as usual. Clearing both returns to the
calendar.

- Signed in, `insights:searchMyJournal` searches note text with the `search_markdown` search index on
  `insightDrafts` (`markdownBody`, filtered by `clerkId`) and the owner's verse notes, and returns a snippet around the
  first match. The client also matches titles, excerpts and source labels, which covers older notes without
  Markdown.
- Signed out, the device's notes are searched in full on the device.
- Every word typed must appear, in the title, the text or the source's name, on the server as on the device.
  Matching ignores case.
- The server reads the owner's notes newest first, grouping each by the source the Journal shows and using the text
  it shows (both inferred from an older note's blocks when needed), and keeps the first 50 that match every word and
  the chosen book or source. It stops when the reading reaches about 8 MiB, 12,000 documents or 2,000 index lookups,
  well inside Convex's per-query limits. Without a filter it then asks the `search_markdown` index for up to 200 more
  candidates among the older notes, within 12 MiB and 20,000 documents in all. The index gets at most 12 words,
  split at apostrophes and other punctuation as Convex splits them, under Convex's 16-term limit (`indexSearchText`);
  matching itself uses up to 32 of the words typed. Blocks are read one at a time against the same limits, and every
  document fetched counts, including index candidates already scanned. Verse notes are matched on the client, which
  already has their full text from `listMyJournal`.
- When a limit stops the reading, the query returns `complete: false` and the list says so: "Only your most recent
  notes were searched." with a filter, or "These results may be incomplete." without one. When more than 50 notes
  match it returns the 50 it read first (newest by activity) with `limited: true`. The list, which also adds title,
  preview and verse-note matches from the client, then says "Matches inside note text stop at 50 notes; add a word to
  narrow them.", together with the incomplete-search notice when both apply. The `group` argument is the
  `sourceGroup` key from `convex/noteSearch.ts`, shared with the client.
- If the server search fails, the list still shows matches from titles and previews and says that searching inside
  notes isn't available.

## Data and server rules

The schema changes are additive (`convex/schema.ts`):

- `insightDrafts` gains `readingAt`, `entryRequestId`, `entryRequestFingerprint` and `readingHistoryKey`, plus
  the index `by_clerk_entry_request`.
- A new table, `journalEntryDeletions` (`clerkId`, `key`, `deletedAt`, indexed `by_clerk_key`), is registered in
  `convex/ownership.ts`.
- `insightDrafts` gains the search index `search_markdown` (search field `markdownBody`, filter field `clerkId`),
  used only by `searchMyJournal`.

No existing field changes, and no migration runs.

- **`createJournalEntry`**: owner-only, validates the day, source and length, and refuses an entry with neither
  note nor reading. It is idempotent per owner and request id. It refuses request ids shaped like history keys. A
  request whose entry was deleted returns `{ id: null, deleted: true }` and creates nothing. The client then keeps
  the text under a new request id, so saving again makes a new entry.
  - Each create stores `entryRequestFingerprint`, a hash of the content it wrote (`entryContentFingerprint` in
    `convex/noteJournal.ts`: text, day, source, reading).
  - A retry while the entry is untouched replaces its content and fingerprint. Untouched means no note revision
    past `entryRequestRevision` (the one the request last left; absent is 0) and the entry still holding exactly
    the fingerprinted content (its current fingerprint is compared, not
    `updatedAt`), so a reading edit in the create's own millisecond still counts. An entry with no stored
    fingerprint is treated as edited. A retry that replaces the text bumps `markdownRevision` and records it in
    `entryRequestRevision`, so a stale editor's save (`saveJournalNote` naming the earlier revision) gets
    `REVISION_CONFLICT`; the same text keeps the revision.
  - Once the entry has been edited (a note revision or a reading change), a retry repeating the fingerprinted
    content, or matching what the entry now holds, returns the entry as a duplicate. Any other retry throws
    `ConvexError({ code: "ENTRY_CONFLICT", id, journalDate })` and changes nothing.
- **`addBlock`** takes an optional `blankLineAfter`; with it, a Markdown note's body gets a blank line after the
  block. On an older block-based note the flag is stored on the new block (`insightDraftBlocks.blankLineAfter`,
  optional) and the Markdown projection ends with a blank line while that block is last; the note keeps its blocks
  and stays block-based. Older clients don't send it and get the same append as before.
- **`createJournalEntry`'s result** also carries `markdownRevision`, the revision the content it reports is at.
  Older clients ignore it.
- **`searchMyJournal`**: owner-only (empty when signed out or for a blank query). Its optional `group` limits results
  to one book or source. It returns `{ results, complete, limited }`: up to 50 matching notes, each as
  `{ kind: "note", id, snippet }` (the client takes the rest from `listMyJournal`), whether the read limits let it look
  at every note it meant to, and whether more than 50 matched.
- **`openReadingEntry`**: opens an older `readingLogs` row, or a legacy `chapterReads` completion, as an editable
  entry once. The new entry keeps the reading's day, source and time (`readingAt` and `createdAt` are the original
  read time). The original row is left as it is.
- **History keys** (`convex/noteJournal.ts`):
  - A legacy completion's key is `legacy-chapter-read:<chapterReadsId>:<readAt>`. The snapshot that
    `preserveLegacyChapterRead` takes of that same read on unmark or reread carries the same key as its request id,
    so one opened entry stands for both.
  - Other logs use `reading:<logId>`.
- **`setJournalReading`**: logs, edits or removes reading on a draft entry, and keeps the first `readingAt` through
  edits. Removing reading from an entry without note text is refused; deleting the entry is the way to remove it.
- **`deleteDraft`**: records the entry's create request id and history key in `journalEntryDeletions` before
  deleting the row. A late create retry then stays deleted, and the original reading the entry was opened from
  doesn't reappear. The original rows and chapter completion are untouched.
- **`listMyReadingLog`**: lists entries that log reading, each with its `note_id`, and hides originals that were
  opened as entries or whose entries were deleted. Whether a chapter mark covers a completion is still decided from
  every stored log, so hiding a mark never makes its completion reappear as a legacy read.
- **Privacy**: `reading_at` is returned only by the owner queries `listMyDrafts`, `getDraft` and `listMyJournal`.
  It is not returned by `getSharedDraft` or the published feed.

## Retired UI and kept APIs

Removed:

- `ReadingLogButton` / `ReadingLogForm`, which logged readings as separate records;
- `ChapterLogView`;
- `useNewNoteLauncher`, which created an empty note when the sheet opened;
- the desktop Log | Notes switch;
- the unsaved entry's **Save note** / **Save entry** button and Day field, and the reader's "Add a note…" step before
  the editor opens.

The other thread's dialog composer was not ported. Its behavior was in `JournalEntryComposer`, which is now part of
`JournalNoteEditor`.
`readingProgress.logReading`, `markChapterRead`, `createJournalNote` (still used by reader verse actions) and older
stored rows remain, so older clients and data keep working.

## Verification

### Working tree on `1ae5bd4` (before review repairs)

- **Passed**: `npx vitest run`, 160 tests in 18 files. These include `tests/journalEntry.test.ts`, the recovered
  backend suite ported against this backend plus new regressions:
  - create → delete → retry leaves nothing in the journal or history;
  - a retry carries earlier edits only while the entry is untouched;
  - history-key request ids are refused;
  - a manual reading opened, edited (date and range), with its reading removed and then deleted stays out of
    history, can't be reopened, and keeps its original row;
  - deleting an opened chapter mark leaves completion alone and doesn't bring back the legacy read, through a later
    unmark and reread;
  - an opened legacy completion stays hidden after deletion, including the snapshot a reread keeps;
  - unmarking while the entry exists lists it once;
  - deleting a new entry keeps completion and its mark, and owner isolation holds.
- **Passed**: both TypeScript projects, `npm run test:auth`, `npm run test:cfm`, `npm run test:browse`,
  `git diff --check` and targeted ESLint, as recorded then.

### Commit `7abe450` (parent)

- **Passed** (parent): production build, both TypeScript projects and all 160 Vitest tests.
- **Passed** (parent, browser QA of the harness): on a phone, a note-only entry's text survived closing and
  reopening the sheet and then saved; a reading-only entry saved; at 320px the header fits.
- **Failed** (parent, browser QA): ReadingChip's Whole chapter / Verses buttons measured 34px, not 44px. The
  unlayered `.segmented-control-button` rule outranked `min-h-11`.

### Review repairs (working tree on `7abe450`, uncommitted)

- The save-in-flight state moved from the composer to the provider, and only the exact content sent is cleared.
- The server conflict above was added.
- Phone sizes: ReadingChip's range buttons use `max-lg:min-h-11!`. The saved editor's Delete note, its
  confirmation, Cancel and the other small actions are 44px below lg, as is the editor's close button. Desktop
  sizes are unchanged.
- The QA fixture uses the same store and the canonical `1nephi` slug.

Checks run on these repairs:

- **Passed**: `npx vitest run` on the affected suites:
  - `tests/journalEntry.test.ts`: an unchanged retry after an edit elsewhere succeeds and the edit stays; a
    changed text, day or reading is refused with `ENTRY_CONFLICT`, still one entry; a retry matching current
    content succeeds; a reading edit also protects the entry;
  - `tests/entryDraftStore.test.ts`: a save in flight is joined, not resent; text added during a slow save is
    kept under a new id; a page follow is replaced; failure keeps the id; conflict and deletion keep the text; an
    account change discards the old outcome; incomplete drafts send nothing;
  - `tests/journalEntryComposer.test.ts`: the saving state is read-only, and the conflict, kept and failed
    notices and their actions render;
  - `tests/entryDraft.test.ts` and `tests/journalNoteEditor.test.ts`.
- **Passed**: a Tailwind compile confirms `max-lg:min-h-11!` emits `min-height: 44px !important` below 64rem.
- **Passed**: `npx vitest run` in full: 174 tests in 20 files.
- **Passed**: `npx tsc --noEmit -p tsconfig.json`, `npx tsc --noEmit -p convex/tsconfig.json` and `git diff --check`.
- **Passed**: ESLint on the changed and new files reports nothing new. `convex/insights.ts` keeps its 47
  pre-existing findings, the same count as at `7abe450`, with none on the changed lines.
- **Not run**:
  - browser QA of these repairs (parent-owned): close and reopen during `?panel&entryDelay=5000`, `?entryConflict`,
    and 44px chip and editor buttons;
  - the production build;
  - real-device keyboards;
  - authenticated backend end-to-end checks;
  - deployment.

### Log card removal and final-review repairs (working tree on `7b2c134`, uncommitted)

- The Log panel (phone sheet and desktop sidebar) no longer shows the "Finished this chapter? / Mark chapter as
  read" card. `ChapterReadToggle`, `NotesPanelContent`'s `footer` prop and the provider's `readerMarkPendingRef`
  were only used by it and are removed. Chapter progress, `markChapterRead`/`unmarkChapterRead`, plans and the
  reading history are unchanged.
- A changed retry of `createJournalEntry` now bumps the revision when it replaces the text (above), so an editor
  opened on the earlier text can no longer save over it at revision 0.
- The same-millisecond test freezes the clock before the backend is set up. Freezing afterwards at an earlier time
  let convex-test's clock, which never runs behind its last commit, put the edit a millisecond after the create.

Checks run on these repairs:

- **Passed**: `npx vitest run` in full: 177 tests in 20 files. The new test in `tests/journalEntry.test.ts` (an
  editor at revision 0 is refused after a changed retry; repeating the request keeps the revision; a further
  changed retry still lands; after an edit a changed retry conflicts) fails against `7b2c134`'s
  `convex/insights.ts`.
- **Passed**: the same-millisecond test 15 times in isolation and `tests/journalEntry.test.ts` 5 times, all green,
  with its `updatedAt === createdAt` precondition holding.
- **Passed**: `npx tsc --noEmit -p tsconfig.json` (includes `qa/`), `npx tsc --noEmit -p convex/tsconfig.json`,
  `git diff --check`, and ESLint on the changed files; `convex/insights.ts` keeps its 47 pre-existing findings,
  none on the changed lines.
- **Not run**: browser QA of the panel without the card, the production build, deployment.

### Parent acceptance (code `5ee9132`, Linux VM, 2026-10-25)

- **Passed:** final diff review of the chapter-card removal and retry revision repair. A changed retry advances
  the note revision and its request baseline; a stale editor is rejected. Earlier review findings are resolved.
- **Passed:** production build with both public Convex URLs set to the verified `fabulous-dogfish-606` dev target.
- **Passed:** independent `npx vitest run tests/journalEntry.test.ts tests/entryDraftStore.test.ts
  tests/journalEntryComposer.test.ts` — 35 tests in three files. The implementer's full 177-test run and both
  type checks are recorded above.
- **Passed:** final component browser checks at 390×844 and 1280×800: Log contains the reading chip, blank writer,
  day and Save entry, with no chapter-completion card and no horizontal overflow.
- **Passed:** earlier component checks of these same components covered the 320×568 single header and 44px
  reading/editor actions, 844×390 scrolling, a note-only save and draft retention, a reading-only save, editing a
  range to verses 3–5, and opening an older reading as an editable entry. The desktop Journal reading popover fit
  inside the note pane. These used synthetic fixtures, not backend persistence.
- **Passed:** shared-store browser regressions: close/reopen during a 15-second save stays read-only with
  "Saving…", then displays the saved text; a conflicting retry keeps local text and can open the other window's
  saved version for comparison.
- **Passed:** simulated visible viewport at 390×844: sheet bottom 360px, caret bottom 352.55px; with a 200px pan,
  the sheet ran from 208px to 560px and its header stayed visible. This does not establish real-device keyboard behavior.
- **Passed:** built real app at `7b2c134`: 1 Nephi 2 rendered 24 verses at 320px without horizontal overflow;
  the merged CFM header's docked Guide, Scripture, Contents and Log controls fit at 320px with 44px targets.
- **Blocked:** authenticated local end-to-end checks: localhost is not an allowed auth origin for the shared dev
  backend. No auth configuration or secrets were changed. The dev browser preview requires Vercel authentication;
  the default browser profile was signed out. The authenticated CLI HTTP fallback also lacked its `curl` executable.
- **Not run:** real iOS/Android keyboard checks and authenticated browser saves against the deployed backend.
- **Passed:** `npm run deploy:notes:development` deployed code `5ee9132` to the explicitly verified
  `dev:fabulous-dogfish-606` target. The push typechecked successfully and added the two journal indexes.
  Post-deploy `function-spec --deployment-name fabulous-dogfish-606` readback returned the expected dev URL and
  all three APIs: `createJournalEntry`, `openReadingEntry`, and `setJournalReading`.

## Rollout requirements

Deploy the Convex schema and functions before, or together with, the frontend. The frontend calls
`insights:createJournalEntry`, `insights:openReadingEntry` and `insights:setJournalReading`, and reads `reading_at`
and `note_id`. It also relies on `createJournalEntry`'s `ENTRY_CONFLICT`. Against an older backend, Log's Save entry and the reading chip would fail; existing notes would still
load. The schema change is additive and needs no backfill.
