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
desktop the nonmodal right panel (`NotesSidebar`), docked to the window's right edge from just below the app header
to the bottom. Every page it opens on, a chapter, a lesson or a chapter guide included, narrows to keep its text
beside the panel rather than under it (the `.app-main` padding rules in `globals.css`). Dragging the panel's left
edge resizes it (`JournalPanelResizer`; the arrow keys do the same in 32px steps once the edge has focus, Home and
End jump to the narrowest and widest, and a double-click or Enter returns to the default of 440px, or 480px from Tailwind's
`xl` breakpoint). The panel is 20rem to 60rem wide and leaves the page at least 30rem. While a chapter's Resources
or Explore column is open it gives up width first, aiming to leave the page 60rem so the scripture keeps room
beside that column; on a window too narrow for that it stays at its 20rem minimum. The chosen width is
kept in this browser's `localStorage` (`vt_journal_panel_width`) and set as `--journal-panel-chosen` on the root
element; CSS derives `--journal-panel-max` and `--journal-panel-width` from it on `body`, so the panel narrows while
the window or the page needs the room and returns to the chosen width when it can. Only a resize that changes the
panel's width saves it; a drag or key press that the current limit absorbs leaves the earlier choice in place. The
edge's announced limits follow the panel's size, the window, and a chapter's Resources or Explore column opening,
closing, or leaving the page. The desktop panel, the page's room for it, the switch to the phone sheet (`useBelowLg`) and the
choice of where Note adds a passage (`BELOW_LG_QUERY`, also used by the chapter reader's sheet and full-screen Explore checks)
all use Tailwind's `lg` breakpoint (64rem), so they agree at any browser default text size. If an
unsaved entry already holds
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

### Notes from a selection

The selection menu (`VerseActionBar`) has two rows. The top row holds the quick marks, **+** (every other style and
color, with Apply or Remove; on a guide it also lists the saved passages the selection overlaps) and Clear. The bottom
row holds **Note**, **Explore** (when available), **Copy** and **More** (Resources, Translations and Focus & share,
where the page offers them; on phones Resources opens as a dialog). There is no Annotate panel and no separate
verse-note dialog.

**Note** (`noteOnPassage` in `InsightBuilderProvider`, through `usePassageNote`) does one of three things:

- When the Journal panel (desktop) or sheet (phone) shows a saved note, or an unsaved entry with text, it adds the
  passage to what is shown. With the Journal closed, an unsaved entry that has text gets the passage. Either way the
  destination is chosen once and passed to the append, so an earlier active note never receives it by mistake.
- Otherwise (the composer, if shown, is blank), when the first selected verse is inside a passage one of your draft
  notes cites (`useVerseNoteRefs`, the same data as the verse note markers), it opens that note.
- Otherwise it starts a new entry holding the quoted passage, linked to the passage (`scriptureSource` for verses, the
  lesson for guide text) and logging reading of it, then opens the panel with the editor focused. On a phone it opens
  the Journal sheet (Escape closes only the sheet, not an Explore panel beneath it) on any page that has one (a
  chapter, or a page that registers itself as a note's source, such as a lesson or chapter guide); other pages open
  the entry on `/notes`.

In the Come, Follow Me scripture pane a verse number selects that verse's text, which opens the same menu; Enter or
Space on it also moves focus into the menu.

### Adding passages

- `addExcerptToNote` adds the selection to the note in view: the unsaved entry whenever the panel shows it (the Log
  view, or any view with no active note) and it has text, otherwise the active note. A passage that starts the
  entry while no editor shows it (none is mounted) also links it to the page in view and today, in the same update.
  An entry already in progress, or one open in Log (whose chip shows the reading Log set), keeps its own source,
  reading and day.
- A published or archived note takes no passages; the menu says to open another note. The passage is added followed
  by a blank line, and the panel opens with that note's editor focused at its end, ready for a thought about the
  passage (a plain text box standing in while the editor loads takes the same focus). A signed-in note that is open
  is extended through the outbox: from the outbox's confirmed copy while that is at least as new as the loaded note
  (a passage just added may not have reached `getDraft` yet), otherwise from the loaded note. One that isn't loaded
  is extended on the server, with `addBlock`'s `blankLineAfter` so the blank line is kept there too. The focus
  request names its note (or the unsaved entry), so no other editor takes it.

### Verse and guide notes moved into the journal (2026-12-04)

Notes written on a verse (`verseAnnotations.body`) and on Come, Follow Me guide text (`guideHighlights.body`) are
copied into journal entries, and the website no longer shows or edits those fields:

- Signed in, `useJournalMigration` (mounted in the provider) calls `journalMigration:migrateMyVerseNotes` page by
  page, passing back the `cursor` it returns, until it reports nothing remaining; an account counts as done only then.
  A failed call is retried every 30 seconds, up to five times per run; after that the account tries again on its next
  load. Each call reads one page of 50 verse annotations and checks each note's key with two index lookups. The same
  hook then moves guide notes from every guide the same way, through `migrateMyGuideNotesPage` (50 guide spans per
  page, the account's own only), so earlier lessons' notes reach the Journal without opening each guide; those entries
  use the labels "Come, Follow Me" and "Chapter guide"; a note whose guide key can't be placed (not a real lesson date
  or a chapter guide key) still becomes an entry, without a link, on the account and on the device alike
  (`shared/guideNoteLink.ts` decides, with the rules of the pages it links: a Monday from 2025-12-29 to 2026-12-21,
  the Come, Follow Me schedule's weeks, checked against it by a test; or a chapter guide key that the chapter guide
  page accepts, with the older D&C book name `sections` read as `doctrineandcovenants`). Each scan (verse notes, guide
  notes) runs again through `requestJournalRescan`, with its own cooldown, when the page comes back into view at least
  a minute after the last scans finished (an earlier return schedules one rescan for the end of that minute), so notes
  written or edited in another app reach an open Journal. A return while a scan is running asks it to repeat once it
  finishes, rather than polling. Note doesn't wait for these scans (see Note below). A guide page also calls
  `migrateMyGuideNotes` with its guide key and its title as the label. A dated Come, Follow Me guide links its lesson
  page, and an AI chapter guide (`ai-guide-<volume>-<book>-<chapter>`) links
  `/chapter-guides/<volume>/<book>/<chapter>`. An entry's `entryRequestId` is `verse-note:<id>:<hash of the note's
  text>` or `guide-note:<id>:<hash>`; those prefixes are reserved (`createJournalEntry` refuses them), and deleting a
  migrated entry records the key in `journalEntryDeletions`, so that version of the note is never copied again.
- A verse note's entry is a link to the verse (labeled with the book's name, for example "1 Nephi 3:7") followed by
  the note, on the day the note was first written (in the reader's time zone, which the client sends as `timeZone` to
  the migration mutations; UTC without it), linked to that verse, without reading. A guide note's entry quotes the
  passage, then the note, linked to the lesson page. The old note text is plain text, so the characters that would
  start Markdown in it (and in a quoted passage) are escaped (`legacyNoteText`) and show as typed: backslashes, `<`,
  `>`, `&`, square brackets, `*`, `_`, backticks, `~`, `|` and `!`, and a heading, list, quote or rule marker at the
  start of a line. Leading indentation becomes non-breaking spaces, so an indented line stays text rather than a code
  block, and a line of only spaces becomes empty, so it still separates paragraphs. Titles drop those escapes, and the
  editor hides an escape's backslash on lines the caret isn't on.
- The original rows keep their text, so mobile and desktop builds that still read verse and guide notes keep working.
  `listMyJournal` stops listing a migrated verse note as a `verse_annotation` row, so older clients show the entry
  instead of both, as long as the note's text is the version that was copied. When an older build edits the note
  afterwards, the edited text is listed again until the next migration, which updates the copy in place if it is still
  untouched and private (keeping a title the reader gave it) and otherwise adds the new version as its own entry (also
  after the copy was deleted). A change to marks alone copies nothing.
- On sign-in, a verse or guide note that wasn't already copied on the device is imported straight into the account
  Journal through `importDeviceNote` (id `device-verse-note-<rowId>-<text hash>-<edit hash>` or the guide equivalent,
  with the row's original dates; a guide note links its lesson page as "Come, Follow Me" or its chapter guide page as
  "Chapter guide"), and its row uploads marks only. The import receipt makes a retried import land once, and the guest
  text is never merged into an account note. A note already copied on the device uploads as that journal entry exactly
  as it is (sync never rewrites a copy). A note imported straight from a row uses an id made from the row, its text
  and its last edit time, so a retry of the same row lands once and any later wording gets a new id. If an older tab
  changed the note after its copy was made and the device hasn't reconciled it yet, both versions arrive as separate
  entries. Sync first reserves the device's whole unowned backlog for the signed-in account in one write
  (`reserveAll`, under the claim lock), so an account change partway through can't hand the rest to another account;
  if that write doesn't fit in storage, sync uploads nothing and says there isn't room to start syncing (as before
  this change). The same write reserves the device's unowned Library folders (`docs/notes-library.md`), and each uploaded note is
  acknowledged with its account id so its folder filing follows it. A folder tree (a top-level folder and everything
  under it) always goes to one account as a whole: claiming a note one at a time claims, in the same write, its folder's
  whole tree together with the tree's other unowned notes and the marks linked to them, so a folder is never
  acknowledged while a note in it is still waiting. A tree that holds another account's folder or note (or a note linked to one) is left for that
  account, with its other notes. A note or mark the device has already given to an account always syncs to that account;
  if its folder belongs to another account, it arrives without that filing, and an unowned journal copy linked to it
  stays behind while its folder's tree belongs to another account. Each claim is checked again against storage as it is written, so another tab's
  change in between can't split a tree. When a verse or guide note's untouched copy is replaced by newer text, the
  new copy keeps the old copy's folder.
  Rows that arrive after the reservation are claimed one at a time, just before each upload. Claiming a
  row also claims, in the same write, the journal copy recorded for it in `noteCopies`, and claiming a copy also
  claims its row, so a note and its marks always go to the same account even if someone signs out midway and another
  account signs in. The bulk reservation skips a row whose linked row already belongs to another account, so that row stays
  free for the account that holds its partner; such a row isn't counted as the signed-in account's backlog either
  (`claimableBy`), so it neither keeps sync reporting unsynced study nor holds up Note. A claim is refused if any of those rows already belongs to another account, and claims take the
  browser lock `vt_device_study_claim` (Web Locks), so tabs signed in to different accounts claim one after another; a
  claim waiting for the lock is dropped if the account changed meanwhile, and nothing uploads for an account that is
  no longer signed in. Other device-study writes don't take the lock: like every device write since device study
  began, they read, change and write the whole `localStorage` value, so two tabs writing at the same instant can still
  overwrite each other (known limitation, 2026-12-04). The website's sync sends marks only for a row
  (`annotationImport` and `guideHighlightImport` with `marksOnly`); without that option the helpers still include the
  note text, as the mobile app's "Copy to my account" expects. A guide note whose guide key gets no link becomes a
  journal entry without one; its span's marks still upload whenever the key is one the annotation rules accept
  (`GUIDE_KEY_PATTERN`), and are dropped only when the server would refuse them. A row claimed for the account before
  this version (an older app's sign-in that stopped before the device acknowledged it) carries no `journal_import`
  flag: it finishes that earlier import, note included, under its original receipt and with the row's own time
  (`deviceCreatedAt`, never later than now, used only when the import creates the account row), and then asks that
  note type's account scan to run again (`requestJournalRescan`: an idle scan starts, a running one repeats once it
  finishes), so the account migration copies the note into the Journal once. Rows this version claims get the flag and take the Journal path:
  verse rows through `verseRowImport`, guide rows through `guideRowImport`, which imports the note (the device copy,
  edited or not, or the row's own note when it was never copied) as a journal entry of its own and uploads the span's
  marks only. A deleted copy stays deleted (the span uploads its marks alone). A verse note's journal entry stores the
  verse it was written on in an optional `verseAnchor` field, set by the account migration and by sign-in imports of
  device verse copies, so the reader keeps showing it on that verse even after the entry's linked passage is changed.
  On the device each verse copy records that verse itself (`verse_anchor`), so a copy kept after an older tab
  changed its row stays on its own verse. Once a claimed verse row's note has imported, the row records it
  (`note_imported`, a hash of the note's text), so a later failure uploading the row's marks doesn't import the note
  again or hold up Note on that verse; the tab that synced also remembers each upload in memory, so Note isn't held
  up when the device couldn't record it. Each row is uploaded on its own: one the server refuses (such as a legacy note
  too long to merge) is retried on the next pass and doesn't stop the rows after it. Known limitations
  (2026-12-05): a tab still running the previous release that signs in on a device where this release already
  copied a guest verse or guide note into the Journal uploads both the copy and the original note, so that note
  arrives twice (as two entries; nothing is lost). And, as before this change, an edit another tab saves to a row
  while that row is uploading is removed with the row when its upload is acknowledged. And when an older app restores
  a verse note to wording that was already moved, Note and the Journal show the existing journal copy of that wording
  (with any edits made to it there) rather than moving it again; the older app's note keeps its text.
  The account span's existing note is kept exactly as stored when a device import carries only marks. (Older-version uploads still merge notes as before, and a
  merge longer than the limit still stops that row's sync, as it did before this change.) Sync runs never overlap; the
  sync repeats (up to five passes) while new rows keep arriving from other tabs, runs again when rows arrive after it
  finished, and shows its "still saved on this device" message if rows are left after five passes.
- A guide page migrates again whenever a note-bearing span appears or a note's text changes, and retries a failed
  guide-note migration every 30 seconds, up to five times, while it is open.
- Signed out, the device's rows on every guide are copied the same way (guide pages with their own title as the
  label, the rest as "Come, Follow Me" or "Chapter guide") into device notes (`device-verse-note-<rowId>-<unique id>`,
  `device-guide-note-<rowId>-<unique id>`); every new copy gets a fresh id, so no copy's id is ever reused. The
  device records each copy in `noteCopies` (keyed `verse:<rowId>` or `guide:<rowId>`, with the copy's id and hashes
  of the copied text and of the copy's saved content (text, day, source and reading), never the text) outside the
  rows, removed with their row once it is synced or deleted, where earlier versions of the editor, which rewrite whole
  rows, leave it alone. A row counts as moved only while its text still equals that copy, so an edit from an older
  tab makes a new copy of the new wording. The previous copy is removed only when it is this device's own and its
  saved content is exactly as it was copied; one that was edited, given a reading or claimed for an account stays as
  its own note. On sign-in, a moved row imports its marks only; its note travels as the imported journal entry.
- Marks stay where they were. Guide passages that hold only a note are no longer drawn on the guide. Signed out, a
  guide note whose copy couldn't be saved (storage full) is listed read-only in the Journal as a "Guide note" until
  its copy is saved, as an uncopied verse note is: the note first, in full, then the quoted passage. The device
  copies are tried again whenever the device's rows or Journal entries change, so deleting an entry to free space
  lets them through.

### Automatic reading

- A note started from **Note** logs reading of its passage. The editor shows the reading as quiet text ("Read John
  1:4") that opens the same editor for the passage and day; there is no checkbox.
- Reading a chapter in the reader for 20 seconds of visible time (not counting time the phone Journal sheet, the
  phone's full-screen Explore or the Resources dialog covers it; Resources is a dialog whenever its own 1024px
  desktop query doesn't match, whatever the browser's text size) logs it (`useAutoReadingLog`), once per chapter
  per day: signed in through `readingProgress:logReading` with request id
  `auto-read:<YYYY-MM-DD>:<volume>:<book>:<chapter>`, signed out as a reading-only device entry with that request id.
  A guest's timer runs only when nobody is signed in on that browser: while a session is being refused or an account
  deletion is pending, it waits, so the reading can't later be claimed by another account. Reading time adds up across
  remounts of the reader; at local midnight the count starts again for the new day, and time read before midnight
  still counts for the earlier day. Leaving the chapter or hiding the page logs a reading that has already reached 20
  seconds. A failed write is retried every minute for its own account, chapter and day, up to ten times, whether or
  not that chapter is still open. Signed-in writes carry `expectedOwner`, so a write queued while switching accounts
  can't land in the other account. A signed-out write (to the device, which only fails when storage is full) belongs
  to its signed-out session: as soon as a sign-in session appears in the tab (even one the app can't use yet, such
  as an account with a pending deletion), that session ends (`endGuestReadingSession`), which clears the guest
  reading time counted so far and drops any write or retry still pending from it; a reader timer started in the
  earlier session adds no more time and saves nothing, so a reading can't be saved
  to the device after someone else has signed in and out and then be claimed by the next account, and a later guest
  session starts from zero. A guest reader reopened in the same session keeps the time its pending reading first
  qualified. The timing lives in `src/features/reading/readingTimer.ts`. The read time saved is
  the moment the chapter qualified (just before midnight for a reading credited to the earlier day), kept through
  retries. While a chapter is read the timer checks in every five seconds; a check-in that runs more than a minute
  late (the tab or computer was asleep) counts reading only up to the last check-in, and starts a fresh span on
  waking. Chapter completion is untouched. Deleting a device's automatic reading is remembered on the device for a
  couple of days, so the same chapter and day isn't logged again.
- On sign-in, a device's automatic reading that is still untouched (no text, the whole chapter, the day in its request
  id) is imported through `logReading` with the same request id and `expectedOwner`, so the account's own timer can't
  log that chapter and day again and a queued import can't land in another account; it keeps its original read time
  (`readAt`, never later than now); when the account already has that log, the earlier of the two times is kept on the
  existing row, and on an entry opened from it that still has the same passage and day. An edited one is imported as
  an ordinary entry. One filed in a Library folder is still logged through `logReading`, then opened as an entry
  (`insights:openReadingEntryUnlessDeleted`, which returns no id instead of failing when the account deleted that
  entry) so its filing has an entry to land on. If the entry was deleted, the reading stays logged and only the
  filing is dropped; any other failure keeps the reading on the device to try again. An automatic reading opened as an entry keeps its `auto-read:` request id in `listMyReadingLog`.
  Automatic logs themselves, and an automatic reading opened as an entry while it still has its passage and day and no
  text, are listed by `listMyReadingLog` and `listMyJournal` only when the caller passes `includeAutomatic: true`
  (without it, `listMyReadingLog` doesn't read automatic logs at all: two `by_clerk_request` ranges skip the
  `auto-read:` request ids) (the website does), so released mobile and desktop builds keep showing only the readings
  people logged. Journal search leaves those unchanged automatic entries out too, on the server and in the browser,
  until something is written in them; on the server each such check reads one log and counts against the search's read
  budget, and `listMyJournal` reads a log only for an empty entry opened from one.
- The reader's reading markers leave out automatic logs (an opened one stays out until something is written in it or
  it is renamed; `listMyDrafts` says whether each draft has text, `has_reflection`), and leave out a reading that
  belongs to a note only on the verses where that note is already marked; a passage of readings is split only where a
  reading that covers both neighbouring verses is hidden at one of them, so a hidden reading isn't listed beside its
  note.
- A Journal day lists reading-only entries and logs on one line, "Read John 1, Alma 32", under the day's notes. Each
  name opens that reading as before. An automatic reading that is still reading-only is left out (and not counted)
  when a manual reading of the same passage on the same day exists (scripture compared by volume, book, chapter and
  verses, so a translation in the link doesn't matter); every other reading keeps its own name on the line, and an
  entry with text is never hidden. A reading counts as automatic only while its passage and day still match its
  `auto-read:` request id; one edited to another passage or day is treated as manual.
- **Note** waits (disabled) while the sign-in session is being restored, and until your notes, the chapter's note
  lookup (which brings each note's has-text flag with it, so no page waits for the whole Journal; the Come, Follow Me
  scripture pane looks notes up only once something is selected), have loaded (signed out, also the device's own note
  migration), and finds a note citing a range from any verse inside it (a moved verse note is also found at its own
  verse, by its stored `verseAnchor` (its source when it has none), however its links were edited: server-moved notes carry a `verse-note:` key and imported
  device copies a `verse-note:device-…` key; a reading's source alone still marks nothing; signed out, also a device
  copy recorded for that verse in `noteCopies`, however its text was edited). Signed in, Note asks the server for the
  verse's older note first, so an edit made since in an older app opens as its current text, and falls back to the
  note found here, also when that check times out or fails. Signed in, when no note is found for the first selected
  verse, Note first asks the server (`journalMigration:resolveMyVerseNote`) to move that verse's older note, if it has
  one, under the stored spellings of the volume and book it knows (each looked up by index: the volume's aliases, the
  book as given, compact, hyphenated and by its catalogue name), and opens the resulting entry, so a note written in
  an older app is never duplicated however far the background scans have got; if that check doesn't answer within 10
  seconds Note shows "Couldn't check for a note on this verse. Try again." While this device still holds a note on
  that verse that hasn't synced, Note says so and asks to try again in a moment, rather than starting a second entry;
  other unsynced study doesn't hold Note up. A lookup that returns after the selection, account or Journal view
  changed, after the Journal panel or sheet was opened or closed, or after the reader started typing in the new
  entry (or autosave turned it into a saved entry), does nothing and keeps the selection, and the button for the new
  selection doesn't show its "Adding…". On a guide, Note always starts an entry for the selected passage, or adds it to the entry in
  view, as **Add to note** did before; it doesn't look for an earlier note on the passage (guide notes moved from
  saved passages are in the Journal, linked to their guide page). When the Journal panel's saved open or closed state is restored after a
  page loads (or another account signs in), any request the reader made to open or close the panel before that restore wins (counted even
  when the panel was already in that state), so Note
  opened first keeps the panel open and a panel closed first stays closed; that action is also saved as the
  panel's preference for the next visit. The existing-note lookup runs only when Note would open a note, never when it adds the
  passage to the entry already in view. A new entry started with Note on a verse links the selected verses and keeps the chapter's comparison
  translations (`translation` and `compare`, `withComparisonQuery`). A moved verse note links the verse by its catalogue name (`1kings`,
  `oldtestament`), whatever spelling an older app stored. While an account deletion is pending, Note is disabled and
  links to finishing it. If the backend refuses the session (the auth provider reports an error, the session has a
  user Convex didn't accept, or a session exists with no account behind it), the menu says the session couldn't be
  verified and links to signing in again, with Note disabled.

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
  read time). The original row is left as it is. If the account deleted that entry, it fails with "Reading not
  found"; `openReadingEntryUnlessDeleted` does the same but returns `{ id: null }` in that case, for device sync.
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
