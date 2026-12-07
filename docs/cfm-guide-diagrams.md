# Come, Follow Me guide diagrams

Two lesson pages show a diagram inside the scripture-first reader, rendered by the app rather than written into the
guide Markdown (`src/features/comeFollowMe/GuideDiagrams.tsx`). The guide files in `content/cfm` are unchanged.

- **`/come-follow-me/2026-11-30`**, after the passage containing Micah 6:8: an illustration of the offerings proposed
  in Micah 6:6–7 above their text labels, then three hand-drawn symbols for what 6:8 requires: a balance (do justly), an open hand offering bread
  (love mercy) and two sets of footprints walking together (walk humbly with thy God). A closed note gives the Hebrew
  ḥesed (Micah 7:18), and a closing line links Matthew 23:23.
- **`/come-follow-me/2026-12-07`**, after the passage containing Zechariah 1:6: Zechariah's eight night visions as a
  numbered sheet of hand-drawn symbols, two across on phones and four across on wider screens. Each opens to a
  one-line meaning and its exact verses; the fifth also shows an illustration of the lampstand and olive trees. The tiles share one `details` name
  (`cfm-2026-12-07-zechariah-visions`), so only one is open at a time. Visions 6–8 (Zechariah 5–6) have dashed frames
  and are marked optional. Verse numbers are the KJV's; the Hebrew numbering is noted where it differs (KJV 1:18–21
  is Hebrew 2:1–4, KJV 2:1–13 is Hebrew 2:5–17). The order and meanings follow the Old Testament Seminary Student
  Study Guide, "Zechariah 1–6: Eight Visions of Zechariah."

`StudyCompanion` takes these as `inserts`, each placed after the verse group that contains its `afterVerse`. Other
lessons pass none and are unchanged.

The symbols are original inline SVG in `src/features/comeFollowMe/guideDiagramArt.tsx`, drawn with the lesson page's
ink and rubric tokens for light and dark themes. The two illustrations are WebP files in `public/cfm/diagrams/`, one
per theme (`<name>-light.webp` on an ivory background, `<name>-dark.webp` with a transparent one), shown through a
`picture` that follows `prefers-color-scheme`, with explicit dimensions and alt text. The text labels and captions
stay in HTML.

Verse references link to the server-rendered passage page, `/share/<volume>/<book>/<chapter>/<verses>`
(`buildShareUrl` in `src/lib/passageShare.ts`), which shows the exact verses without JavaScript.

Each diagram is a native `details`, open by default, and every part opens with the keyboard and without JavaScript.
The lesson page itself still waits for JavaScript to read the device's faith tradition, as every lesson page does.
