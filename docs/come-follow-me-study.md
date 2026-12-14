# Come, Follow Me daily study

Curated Come, Follow Me weeks have a daily study page beside the full lesson guide. Each one offers seven short
studies, one for each day from Monday to Sunday, along with family and class activities and a notebook of the
reader's own notes and marks for the week. The daily selections, questions and activities were prepared with AI, and
the page says so in its footer.

## Where it appears

- `/come-follow-me` shows the daily study in place of this week's lesson when the week is curated. In the lesson
  lists, a linked card for a curated week opens its study page. Other weeks keep their lesson guide or reading list.
- `/come-follow-me/<Monday>/study` is the study page for one curated week, where `<Monday>` is the week's start date
  in `YYYY-MM-DD` form. `#day-YYYY-MM-DD` opens a given day. Without it, the page opens today, or Monday when today
  falls outside the week. Each saved reflection links back to its day this way.
- The browser tab shows the selected study section and reading. A native day link can create a history entry
  without the Next.js route state. WeeklyStudy keeps the study route on that entry so Back from a full guide
  restores both the selected day and its tab title.
- The page links to the week's chapters, to the full guide when one is published, and to the previous and next
  weeks. Pressing the date opens a list of every scheduled week. A curated week opens its study page and any other
  week opens its lesson.
- When the week has a guide, Continue at returns to the last verse the reader reached in it. The verse is kept in
  this browser's local storage for each lesson and each account or signed-out device, so the link doesn't appear
  when local storage is unavailable.

## Full weekly guide on the web

A published guide at `/come-follow-me/<Monday>` opens to an overview. Readers can expand the background and
introductory material or choose a chapter by its title. Icons on the right side of the header switch between Overview,
Insights, Chapters, Lesson ideas and Sources. Hover or focus an icon to see its label. Older guides put their
synthesis under Insights and omit Lesson ideas when they have no plan.

Only Overview shows the lesson cover, title, summary and actions to start reading, open Daily study when
available or add a lesson note. Other tabs and chapters open at the top of the page below the floating
header, even when its controls wrap onto two rows. Weeks without a published guide keep their lesson banner.

Chapters shows one chapter at a time. Select the open-book icon or its context label to read a note in
place beneath the verses. A red line sets the note apart from scripture. Read full commentary reveals the rest
of a longer note. The links at the end follow the assigned
reading order, including gaps and changes of book. Contents still lists the whole guide. Links to a heading,
passage or verse open its section and chapter, including any collapsed commentary. The original text stays in
source order within each highlight index so existing marks keep their place.

## What a reader can do

- **Daily study.** Read the day's passage, open a comparison passage beside it, and follow a link to the same
  verses in the guide or the chapter reader.
- **Reflect.** Each day has one question and a text box. Save to Journal creates a journal entry only when the reader
  presses it, and the entry doesn't log a reading. Signed-out readers save to the device, and signed-in readers save
  to their account, as described in `docs/device-study.md`. Saved reflections appear under the question and open in
  the journal editor. Unsaved text is kept in memory only. It stays while the reader moves around the app in one
  session and is lost on reload or when the reader signs out.
- **My week.** Journal notes linked to the week's lesson or study page, notes on the assigned chapters and notes on
  the daily passages, including notes written before this week. These are followed by the reader's highlights and
  underlines in the assigned chapters, the daily passages and the week's guide. Simple mode hides this section and
  the reflection box.
- **Family & class.** One activity for children and one discussion question for a class, with a link to the guide's
  weekly study and discussion plan when the guide has one. Scripture references in them open in the same passage
  dialog as the rest of the page.

The feature reuses existing journal entries and verse and guide annotations. It adds no Convex tables.

## Authoring

The curated weeks live in `content/cfm/daily-study.json`, keyed by each week's Monday. It covers September 28, 2026
through January 3, 2027, fourteen weeks in all.

```json
{
  "2026-12-21": {
    "days": [
      { "title": "A great light", "read": "isaiah 9:2-3", "compare": "matthew 4:13-16", "question": "..." }
    ],
    "theme": "...",
    "family": "Read Luke 2:7 and ...",
    "discussion": "Read Luke 2:15–20. ..."
  }
}
```

- `days` holds seven entries, Monday first. Each date comes from its position in the list.
- `read` and `compare` are a book slug from the scripture catalog, a chapter and a verse or verse range, such as
  `1peter 2:21-24` or `doctrineandcovenants 19:16-19`. The build stops on a reference that doesn't exist.
- `theme` is optional. It titles a week that has no published guide and is ignored once a guide exists.
- `family` and `discussion` are plain text. Cite scripture in its standard form, such as `Luke 1:34–38` or
  `Doctrine and Covenants 110:13–15`, and name the book again for a second range in the same chapter.
- Questions are invitations to ponder. Put quoted scripture in quotation marks, keep its KJV spelling inside the
  quotation, and use US English everywhere else. Keep every claim supported by the verses cited.
- `tests/dailyStudy.test.ts` checks that every week has seven days and that each reference names real verses in
  the bundled scripture.

## Calendar

`src/lib/comeFollowMe.ts` holds the 2026 and 2027 schedules used by the website and the mobile app. The 2027 New
Testament schedule follows the Church's published manual,
[Come, Follow Me for Home and Church, New Testament 2027](https://www.churchofjesuschrist.org/study/manual/come-follow-me-for-home-and-church-new-testament-2027?lang=eng),
checked on 2026-12-12. The reading suggested for Easter and Christmas weeks is the app's own choice. The desktop app is
unchanged.
