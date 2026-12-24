export type ReleaseNoteKind = "new" | "improved";

export type ReleaseScreenshot = {
  /** A file under public/, e.g. /release-notes/2.10.0-explore.webp. */
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  /**
   * The screenshot was taken after this release, from the interface of the day. Set it on any screenshot
   * captured later than the release it illustrates, so it's never mistaken for how things looked then.
   */
  currentInterface?: boolean;
};

export type ReleaseNoteItem = {
  kind: ReleaseNoteKind;
  text: string;
  screenshot?: ReleaseScreenshot;
};

export type Release = {
  version: string;
  /** The day the release reached master (the release merge's commit date), YYYY-MM-DD. */
  date: string;
  /** For a release gathering earlier work on master, the day that work began. */
  since?: string;
  title: string;
  items: ReleaseNoteItem[];
  /** The master commit that made this release; omitted until a prepared release is merged. */
  masterCommit?: string;
  /** Short hashes of the commits the notes describe. Not shown. */
  commits: string[];
};

export type UnreleasedNotes = {
  title: string;
  items: ReleaseNoteItem[];
};

export const UNRELEASED_TITLE = "Upcoming changes";

export const RELEASES: readonly Release[] = [
  {
    version: "2.32.0",
    date: "2026-12-24",
    title: "Explore beside the verse on phones",
    items: [
      {
        kind: "improved",
        text: "On phones, Explore now opens in a sheet with the word’s meaning first, so you can keep reading the verse above it. Drag the sheet up for more room.",
        screenshot: {
          src: "/release-notes/2.32.0-phone-explore.webp",
          width: 780,
          height: 1688,
          alt: "1 Nephi 1 on a phone with the word afflictions highlighted, and its meaning in a sheet over the lower half of the screen.",
          caption: "Select a word and choose Explore to read its meaning beneath the verse.",
        },
      },
      {
        kind: "improved",
        text: "In Come, Follow Me guides, the lesson banner now appears only on Overview. Chapters and other sections open just below the navigation bar.",
      },
    ],
    commits: ["424ac75a", "fe3b85b6", "41a898b5", "e9512b64", "da306d93"],
  },
  {
    version: "2.31.1",
    date: "2026-12-14",
    title: "A lighter look for study guide context",
    items: [
      {
        kind: "improved",
        text: "Look for the open book beneath a passage to read its context. A thin red line separates the commentary from scripture while you read.",
        screenshot: {
          src: "/release-notes/2.31.1-guide-context.webp",
          width: 1536,
          height: 1314,
          alt: "Malachi 1 with Chapter context closed and the commentary for verse 1 open beside a thin red line.",
          caption: "Select the open book to read a passage’s context without leaving the chapter.",
        },
      },
    ],
    masterCommit: "8104ba9e",
    commits: ["f2e3f779"],
  },
  {
    version: "2.31.0",
    date: "2026-12-14",
    title: "A simpler way to study Come, Follow Me",
    items: [
      {
        kind: "improved",
        text: "Weekly guides now open with a short overview. Use the icons at the top right to explore insights, read the chapters, or find lesson ideas and sources.",
        screenshot: {
          src: "/release-notes/2.31.0-guide-overview.webp",
          width: 1600,
          height: 1739,
          alt: "The Malachi guide shows the Insights label under the lightbulb icon, a short introduction and a list of four chapters.",
          caption: "Start with a question, open the historical background or choose a chapter by its title.",
        },
      },
      {
        kind: "improved",
        text: "Read one chapter at a time. The links at the end take you to the next or previous chapter in the week’s reading, even when the assignment skips chapters or changes books.",
        screenshot: {
          src: "/release-notes/2.31.0-guide-chapter.webp",
          width: 1536,
          height: 992,
          alt: "Malachi 3 opens with a chapter context button and the first verse, followed by a button for that verse’s context.",
          caption: "Open the context for a single passage as you read.",
        },
      },
      {
        kind: "improved",
        text: "Browser tabs now start with the chapter or section you’re viewing, so you can tell your open tabs apart at a glance.",
      },
    ],
    commits: ["b1056ae8", "36afd557"],
    masterCommit: "cfb792fc",
  },
  {
    version: "2.30.0",
    date: "2026-12-13",
    title: "Smoother chapter swiping on Android and iOS",
    items: [
      {
        kind: "improved",
        text: "On Android and iOS, swipe left or right to see which chapter you’ll open, or flick to change chapters quickly. Swipes and the Previous and Next buttons now take you across books and volumes.",
      },
    ],
    masterCommit: "f3b2cb6d",
    commits: ["49e0406b", "efff118b", "bf8479d0", "cabf65a3", "f96cc3fa"],
  },
  {
    version: "2.29.0",
    date: "2026-12-12",
    title: "Daily study for Come, Follow Me",
    items: [
      {
        kind: "new",
        text: "Come, Follow Me now has 98 daily studies from September 28, 2026 through January 3, 2027. Choose a day, read a short passage and save your reflection to your Journal. The daily selections, questions and activities were prepared with AI.",
        screenshot: {
          src: "/release-notes/2.29.0-daily-study.webp",
          width: 1600,
          height: 1274,
          alt: "The December 12 study shows Zechariah 9:9–10 beside a question about the King who comes riding a donkey, with a place to write and save a reflection.",
          caption: "Choose a day at the top of the lesson. You can save a reflection on this device even when you’re signed out.",
        },
      },
      {
        kind: "new",
        text: "Choose Compare to read a related passage without leaving the day’s study. On a wide screen the two passages appear side by side.",
        screenshot: {
          src: "/release-notes/2.29.0-compare-passages.webp",
          width: 1600,
          height: 729,
          alt: "The December 22 study shows Isaiah 9:6–7 and Luke 1:31–33 in two columns under the title Unto us a child is born.",
          caption: "In the Christmas lesson, compare Isaiah’s prophecy with the angel’s words to Mary.",
        },
      },
      {
        kind: "new",
        text: "My week gathers your Journal entries, highlights and underlines for the lesson. Open Family & class for an activity with children and a question to discuss together.",
        screenshot: {
          src: "/release-notes/2.29.0-family-class.webp",
          width: 1600,
          height: 518,
          alt: "The Family & class tab pairs an activity about Jesus entering Jerusalem with a discussion of Zechariah’s words about small things.",
          caption: "Open a scripture reference to read the verses together, then return to the activity or discussion.",
        },
      },
      {
        kind: "improved",
        text: "The weekly reading calendar now runs through 2027. In Daily study, select the date to jump to another week. If you’ve been reading the full guide in this browser, choose Continue at to return to your verse.",
      },
      {
        kind: "improved",
        text: "The menu for a word in a lesson’s introduction now includes Copy alongside Explore. In Chrome on Android, the browser’s Copy and Share toolbar no longer covers Verse Together’s selection menu in chapters and lessons.",
        screenshot: {
          src: "/release-notes/2.29.0-copy-word.webp",
          width: 1512,
          height: 518,
          alt: "The word rebuilding is selected in the introduction to Holiness unto the Lord. The menu offers Explore and Copy.",
          caption: "Select a word in the introduction to copy it or explore its meaning.",
        },
      },
    ],
    commits: ["78cc12f9", "536fc257", "82278757", "b7590fb1", "c50c2cfd", "92d20656"],
    masterCommit: "467a9311",
  },
  {
    version: "2.28.0",
    date: "2026-12-06",
    title: "Install the app",
    items: [
      {
        kind: "new",
        text: "Verse Together can be installed as an app from the website on phones, tablets and computers. It opens in its own window, and chapters you’ve opened recently stay readable without a connection. Settings → Account shows how to install it.",
      },
    ],
    commits: ["a4047612"],
    masterCommit: "ad3f6528",
  },
  {
    version: "2.27.0",
    date: "2026-12-06",
    title: "Notes in your Journal, a Library and a docked panel",
    items: [
      {
        kind: "new",
        text: "The Journal has a Library view for organizing notes: folders, tags and an index of your notes by scripture, with [[links]] between notes and a list of the notes that link to the one you’re reading.",
      },
      {
        kind: "improved",
        text: "The selection menu is simpler: tap a color to mark, + for other styles, and Note, Explore, Copy and More. Note opens your journal with the passage quoted, or the note you already wrote on that verse, and your older verse notes now appear as journal entries.",
        screenshot: {
          src: "/release-notes/2.27.0-selection-menu.webp",
          width: 1312,
          height: 558,
          alt: "A selected verse in Mosiah 4 with the selection menu above it: a row of highlight colors, an underline, a plus button and a close button, then Note, Copy and More.",
          caption: "The new selection menu: a color marks the words, + opens other styles, and Note writes about them.",
        },
      },
      {
        kind: "new",
        text: "Reading is logged for you: a chapter you spend time reading, and the passage of any note you write, are logged automatically. The journal lists a day's reading on one quiet Read line.",
      },
      {
        kind: "improved",
        text: "Writing in the Journal is simpler: Log opens straight into the editor and notes save as you type, with no Save button. Search your notes or filter them by book on the Journal page, and see your other notes on a chapter from the Journal panel.",
      },
      {
        kind: "improved",
        text: "On a computer, the Journal panel now sits along the right edge of the window and moves the scripture or lesson aside instead of covering it. Drag its left edge to make it wider or narrower; it remembers the width you choose.",
        screenshot: {
          src: "/release-notes/2.27.0-docked-journal.webp",
          width: 1600,
          height: 1000,
          alt: "A Come, Follow Me lesson on Jeremiah 31 with the Journal docked along the right edge, holding a note that quotes Jeremiah 31:13 above a reflection question.",
          caption: "The Journal docked beside a lesson, with a note on Jeremiah 31:13; the lesson text moves aside to make room.",
        },
      },
      {
        kind: "improved",
        text: "Resources on the website now shows Come, Follow Me commentary for Lamentations 1 and 3, which share a lesson with Jeremiah.",
      },
    ],
    commits: ["7f18b0f6", "1b317e90", "eeddb6b9", "8972dbe2"],
    masterCommit: "3323b2e0",
  },
  {
    version: "2.26.1",
    masterCommit: "e9f2257a",
    date: "2026-11-18",
    title: "A selection menu clear of longer selections",
    items: [
      {
        kind: "improved",
        text: "When you select several lines of scripture, the selection menu now opens above or below the whole selection, instead of over its lower lines, when there is room.",
      },
    ],
    commits: ["79118d55"],
  },
  {
    version: "2.26.0",
    masterCommit: "82323468",
    date: "2026-11-09",
    title: "Fresh journal prompts and tidier word sources",
    items: [
      {
        kind: "improved",
        text: "The journal’s invitation to reflect now shows a different question and artwork each time you visit, from a larger set of questions, and Choose another prompt changes both.",
        screenshot: {
          src: "/release-notes/2.26.0-journal-prompts.webp",
          width: 1588,
          height: 608,
          alt: "The journal’s invitation to reflect: a reflection question set over scripture artwork, with Write a reflection and Choose another prompt buttons beneath it.",
          caption: "A reflection question and artwork in the journal; Choose another prompt changes both.",
        },
      },
      {
        kind: "improved",
        text: "Greek and Hebrew word results are simpler to read, with source links and details kept in an expandable footer.",
        screenshot: {
          src: "/release-notes/2.26.0-language-details.webp",
          width: 788,
          height: 1692,
          alt: "The Explore panel for “Word” in John 1:1, showing Greek and Hebrew lexicon matches under Biblical languages, with a collapsed Sources & details footer beneath them.",
          caption: "Greek and Hebrew results for “Word”, with sources and details folded into a footer.",
        },
      },
    ],
    commits: ["b6af8f80", "57db3622"],
  },
  {
    version: "2.25.2",
    masterCommit: "91f0b066",
    date: "2026-11-09",
    title: "A selection menu that waits for you",
    items: [
      {
        kind: "improved",
        text: "The selection menu stays out of the way while you select or adjust text, and comes back when you finish.",
      },
    ],
    commits: ["103f1430"],
  },
  {
    version: "2.25.1",
    masterCommit: "d6b18132",
    date: "2026-11-05",
    title: "Unlimited chapter guides for chosen accounts",
    items: [
      {
        kind: "improved",
        text: "Chosen accounts can be given unlimited personal chapter-guide generation, lifting the per-reader daily and 30-day limits for them. Limits shared by all readers still apply to those accounts.",
      },
    ],
    commits: ["5eba8556"],
  },
  {
    version: "2.25.0",
    masterCommit: "868b3ed0",
    date: "2026-11-05",
    title: "Simple reading with study tools",
    items: [
      {
        kind: "improved",
        text: "On desktop, the arrow in the header now turns simple mode on and off. The reader’s text stays in place when you switch, and selection tools, annotations, and notes stay available in simple mode.",
        screenshot: {
          src: "/release-notes/2.25.0-simple-mode.webp",
          width: 1600,
          height: 1090,
          alt: "The reader in simple mode on desktop: the header shows only the Verse Together name and the arrow that turns simple mode off, and 1 Nephi 3:7 is selected with its menu open, showing the highlight and underline buttons, New Note, Annotate, Resources and Focus scripture.",
          caption: "Simple mode, turned on with the header arrow, with the selection menu’s marks and Annotate still available.",
        },
      },
    ],
    commits: ["c9911063"],
  },
  {
    version: "2.24.1",
    masterCommit: "badb6bf9",
    date: "2026-11-05",
    title: "Easier-to-follow text and labeled navigation",
    items: [
      { kind: "improved", text: "The reader’s default Comfortable text width is narrower on larger screens, so lines are easier to follow. Comparing translations still gets more room, and the Wide and Full choices work as before." },
      {
        kind: "improved",
        text: "The main navigation shows labels with its icons, including on phones, though narrower desktop windows with page controls in the header may label only the current page. In the reader, a small arrow by the chapter name shows it opens the chapter picker, and the one-time tip about selecting text no longer appears.",
        screenshot: {
          src: "/release-notes/2.24.1-navigation.webp",
          width: 1600,
          height: 86,
          alt: "The app header with the main navigation labeled Browse, Journal and Come Follow Me beside their icons, and the chapter picker showing Mark 9 with a small down arrow.",
          caption: "Labeled navigation, and an arrow showing Mark 9 opens the chapter picker.",
        },
      },
      { kind: "improved", text: "While a chapter guide is being written, its page lines up the heading and progress in one column with less explanatory text, and the status in Resources is more compact." },
    ],
    commits: ["e5337a97", "0225f175", "240c5d6f", "0788b308", "67d953c0"],
  },
  {
    version: "2.24.0",
    masterCommit: "943969f3",
    date: "2026-11-05",
    title: "Chapter guide progress and human review",
    items: [
      { kind: "improved", text: "While a chapter guide is being written, a progress bar shows which step it’s on. If an attempt doesn’t finish, you can see where it stopped and when it can be requested again." },
      { kind: "improved", text: "Chapter guides get up to three rounds of corrections from the reviewer, instead of one. A guide that still needs corrections after that shows that it needs a little additional human review, and its draft is kept, unpublished, for a reviewer or admin to look at and decide whether to continue." },
      { kind: "new", text: "A new chapter guide reviewer role can read the drafts held for human review and continue them, without access to spending or generation controls. Reviewers find it under Chapter guide reviews in the account menu and in Settings." },
    ],
    commits: ["eadea825", "1ab8b8e7"],
  },
  {
    version: "2.23.0",
    masterCommit: "1d4826a3",
    date: "2026-11-04",
    title: "Clearer side-by-side comparisons and reading controls",
    items: [
      {
        kind: "improved",
        text: "Side by side comparison now lines verses up in clean columns at your reading size, and shows Joseph Smith Translation wording beside the KJV.",
        screenshot: {
          src: "/release-notes/2.23.0-side-by-side.webp",
          width: 1600,
          height: 408,
          alt: "Mark 9:3 through 6 in three aligned columns headed KJV, JST and BSB, with the JST's added wording in verse 4 underlined and a dash where the JST has no passage.",
          caption: "KJV, JST and BSB lined up verse by verse.",
        },
      },
      {
        kind: "improved",
        text: "The reading appearance menu is simpler, with a full-width text size slider and grab handle, no text width option on phones, easier Bible controls, and a Joseph Smith Translation switch you no longer have to expand a section to reach.",
        screenshot: {
          src: "/release-notes/2.23.0-reading-appearance.webp",
          width: 768,
          height: 976,
          alt: "The reading appearance menu, with a full-width text size slider, typeface and text width choices, Your Bibles, and a Joseph Smith Translation switch.",
          caption: "The simplified reading appearance menu.",
        },
      },
      { kind: "improved", text: "The Bibles you turn on to compare now stay on as you move between chapters and other pages, until you turn them off. Your choice is saved on this device." },
    ],
    commits: ["3b706a45", "18b88b75", "3ba2ef79"],
  },
  {
    version: "2.22.1",
    masterCommit: "c8dbb7b3",
    date: "2026-11-04",
    title: "Clearer chapter text without study path light bulbs",
    items: [
      { kind: "improved", text: "The study path light bulbs beside verses are gone, leaving the chapter text clearer." },
    ],
    commits: ["290926c2"],
  },
  {
    version: "2.22.0",
    masterCommit: "c2b9af56",
    date: "2026-11-04",
    title: "AI-written guides to whole chapters",
    items: [
      { kind: "new", text: "Signed-in readers can request an AI-written guide to a whole chapter from Resources, shared with everyone once it's saved." },
      {
        kind: "new",
        text: "Selecting verses shows the guide's matching verse groups, and each opens the guide in a reader laid out like Come, Follow Me lessons.",
        screenshot: {
          src: "/release-notes/2.22.0-chapter-guides.webp",
          width: 1568,
          height: 1908,
          alt: "The chapter guide for 1 Nephi 1, with verses 1 through 3 above their opened context, headed Nephi introduces himself and his record.",
          caption: "A chapter guide's verse group with its context open.",
        },
      },
    ],
    commits: ["47932f88"],
  },
  {
    version: "2.21.0",
    masterCommit: "c2e53e73",
    date: "2026-11-01",
    title: "Smoother journal writing and scripture study",
    items: [
      { kind: "improved", text: "Journal notes save automatically while you write. Add to Note keeps selected passages in the note you are currently composing, including a new reading log note." },
      { kind: "improved", text: "The mobile journal formats headings, bold, links, quotes, lists, and code while you write, just like the website." },
      { kind: "improved", text: "Scripture has more reading room when both desktop side panels are open." },
      { kind: "improved", text: "Highlighting scripture reopens the selection menu while Resources or word study stays open, including when you select the same word again." },
    ],
    commits: ["4782b3cb", "9a98aa40", "9cbb2d33"],
  },
  {
    version: "2.20.5",
    masterCommit: "578748d7",
    date: "2026-10-30",
    title: "Clearer Hebrew and Greek word exploration",
    items: [
      {
        kind: "improved",
        text: "Hebrew and Greek word exploration uses outlined word cards, clearer language groups, and full-width controls to show more words.",
        screenshot: {
          src: "/release-notes/2.20.5-biblical-languages.webp",
          width: 856,
          height: 2256,
          alt: "Explore for God in Genesis 1, with Hebrew and Greek words grouped in outlined cards and controls to show all matching words.",
          caption: "Hebrew and Greek word cards in Explore.",
        },
      },
    ],
    commits: ["cf55016"],
  },
  {
    version: "2.20.4",
    masterCommit: "9e1f969",
    date: "2026-10-30",
    title: "Safer journal sync and compact mobile controls",
    items: [
      { kind: "improved", text: "The mobile journal editor uses compact reading controls, with the verse range and date available in an expandable summary." },
      { kind: "improved", text: "Desktop sync preserves journal notes when removing older readings and avoids duplicate notes after a retried save. Reader settings keep your latest changes when account preferences finish loading." },
    ],
    commits: ["3d5d996e", "0f9e6bf3"],
  },
  {
    version: "2.20.3",
    masterCommit: "e228e376",
    date: "2026-10-29",
    title: "Smoother mobile account and selection controls",
    items: [
      {
        kind: "improved",
        text: "The testing signup page uses the VerseTogether wordmark in its heading.",
        screenshot: {
          src: "/release-notes/2.20.3-testing-wordmark.webp",
          width: 1392,
          height: 1378,
          alt: "The testing signup page with the VerseTogether wordmark in its heading above an empty signup form.",
          caption: "The testing signup heading uses the VerseTogether wordmark.",
        },
      },
      { kind: "improved", text: "On mobile, tap outside the selected scripture text or action bar to clear the selection, including unselected words in the same verse." },
      { kind: "improved", text: "Google and passkeys share one list in account settings, with compact passkey setup and a sign-in-again action that returns you to finish." },
    ],
    commits: ["7a7bb2c", "800772c", "2b81a64"],
  },
  {
    version: "2.20.2",
    masterCommit: "92e18ee",
    date: "2026-10-29",
    title: "Sign-in methods together",
    items: [
      { kind: "improved", text: "Account settings groups passkeys with your other sign-in methods in one section." },
    ],
    commits: ["49b47a5"],
  },
  {
    version: "2.20.1",
    masterCommit: "1749eda",
    date: "2026-10-29",
    title: "Simpler signup and account spacing",
    items: [
      {
        kind: "improved",
        text: "The testing signup page has a simpler heading and less introductory text.",
        screenshot: {
          src: "/release-notes/2.20.1-testing-signup.webp",
          width: 1392,
          height: 1378,
          alt: "The testing signup page with the heading Help test Verse Together above the signup form.",
          caption: "A simpler introduction to testing Verse Together.",
        },
      },
      { kind: "improved", text: "Account settings leaves space between the device list and the button to sign out other devices." },
    ],
    commits: ["8374c79", "ea7d4f1"],
  },
  {
    version: "2.20.0",
    masterCommit: "4effc6d",
    date: "2026-10-29",
    title: "Sign in with a passkey",
    items: [
      {
        kind: "new",
        text: "Add a passkey in Account settings, then sign in with your fingerprint, face, device PIN, or security key. You can name and remove your passkeys, and Google sign-in remains available.",
        screenshot: {
          src: "/release-notes/2.20.0-passkey-sign-in.webp",
          width: 876,
          height: 630,
          alt: "The sign-in screen with Continue with Google and Sign in with a passkey buttons, followed by supported device options.",
          caption: "Use a passkey you've added to sign in with your device or security key.",
        },
      },
    ],
    commits: ["7273400"],
  },
  {
    version: "2.19.0",
    masterCommit: "ddd553c",
    date: "2026-10-29",
    title: "Android links and study paths",
    items: [
    { kind: "improved", text: "Settings groups the feature guide and privacy policy as quiet footer links." },
    { kind: "improved", text: "Scripture links can open in the Android app, and signed-in Android readers can research study paths for uncached chapters." },
    ],
    commits: ["812ec0f", "e121122", "6114994"],
  },
  {
    version: "2.18.0",
    masterCommit: "9682a2e",
    date: "2026-10-28",
    title: "Feature guide and desktop study tools",
    items: [
      {
        kind: "new",
        text: "Open the feature guide from Settings for a visual catalog of short demos, written steps and shareable links to each topic.",
        screenshot: {
          src: "/release-notes/2.18.0-feature-guide.webp",
          width: 1600,
          height: 1044,
          alt: "The feature guide's visual topic cards for reading, search, Bibles, comparisons and scripture marks.",
          caption: "Find a topic, watch its short demos, and follow the written steps.",
        },
      },
      { kind: "improved", text: "Account settings uses clear sign-in and device cards with icons, connection badges and sign-in dates, puts this device first, and separates account deletion from everyday controls." },
      { kind: "improved", text: "Removed the old study plans pages; the journal and reading progress remain available." },
      { kind: "improved", text: "Settings tabs slide smoothly between sections, matching the main navigation and respecting reduced motion." },
      { kind: "improved", text: "The Rust desktop app adds the website's menu beside selected words, named and reorderable quick marks with any style or color, grouped lesson contents, a centered Bibles dialog, links to All settings and the privacy policy, and a compact layout for small windows." },
    ],
    commits: ["3ec0cfc", "77b63ad", "250ba26", "a7bf851", "8cd93f1", "9b9de9b", "b1d778a", "25f09ca"],
  },
  {
    version: "2.17.0",
    masterCommit: "48584b6",
    date: "2026-10-28",
    title: "Mobile testing and account recovery",
    items: [
      {
        kind: "new",
        text: "Volunteer for Android app testing or join the iOS waiting list through a shared signup link.",
        screenshot: {
          src: "/release-notes/2.17.0-tester-signup.webp",
          width: 1292,
          height: 1176,
          alt: "The mobile testing signup form with Android and iOS choices, empty name and email fields, and email consent.",
          caption: "Join Android testing or the iOS waiting list without an account.",
        },
      },
      { kind: "improved", text: "Account settings asks you to sign in again when your session is too old to load devices, and shows progress when retrying sign-in methods and sessions." },
      { kind: "improved", text: "The privacy policy link stays at the bottom of Settings on short pages and follows the content on longer pages." },
    ],
    commits: ["202964b", "ea79c3a", "b6075c8"],
  },
  {
    version: "2.16.0",
    date: "2026-10-28",
    title: "Explore beside the lesson scripture",
    items: [
      {
        kind: "improved",
        text: "In Come, Follow Me lessons, Explore sits beside the scripture instead of at the far edge of the window.",
        screenshot: {
          src: "/release-notes/2.16.0-lesson-explore.webp",
          width: 1600,
          height: 1247,
          alt: "The Come, Follow Me lesson beside an Explore panel for knew, positioned next to the scripture column.",
          caption: "Explore stays beside the lesson’s scripture column.",
        },
      },
    ],
    masterCommit: "c964037",
    commits: ["a8be363"],
  },
  {
    version: "2.15.0",
    date: "2026-10-28",
    title: "Desktop sync, reading and word exploration",
    items: [
      { kind: "new", text: "Approve the native desktop app in your browser to connect your account and sync study data." },
      {
        kind: "improved",
        text: "On desktop, move between chapters with the Left and Right arrow keys, or use the next-chapter link below the verses.",
        screenshot: {
          src: "/release-notes/2.15.0-next-chapter.webp",
          width: 1600,
          height: 410,
          alt: "The last verse of 1 Nephi 1 with a Next chapter link below it on desktop.",
          caption: "Continue reading with the next-chapter link below the verses.",
        },
      },
      {
        kind: "improved",
        text: "Scripture and the Journal panel sit together in a centered layout. Log starts with reading only; choose Add a note to expand the full Markdown editor in the same panel.",
        screenshot: {
          src: "/release-notes/2.15.0-journal.webp",
          width: 1600,
          height: 761,
          alt: "1 Nephi 1 beside the Journal panel, showing a reading chip, Add a note, a day field and Log reading.",
          caption: "Log reading or start a note in the Journal beside the chapter.",
        },
      },
      {
        kind: "new",
        text: "Select a word anywhere in Come, Follow Me to explore study helps, biblical languages, definitions, and word history in a sidebar beside the lesson.",
        screenshot: {
          src: "/release-notes/2.15.0-lesson-explore.webp",
          width: 1600,
          height: 1153,
          alt: "The Come, Follow Me lesson Before I Formed Thee in the Belly I Knew Thee beside an Explore sidebar for knew, with a Topical Guide study help.",
          caption: "Explore a word selected in the lesson title.",
        },
      },
    ],
    masterCommit: "17ec108",
    commits: ["daec09e", "f11c790", "ca2d0cd", "7d21571"],
  },
  {
    version: "2.14.0",
    date: "2026-10-28",
    title: "Account control and desktop Bibles",
    items: [
    { kind: "improved", text: "Adding a Bible on desktop now opens in a centered panel with search and language controls beside the results, plus a language grid for easier browsing." },
    {
      kind: "new",
      text: "A privacy policy at versetogether.org/privacy explains what the website and the app keep, what they send to other services, and how to delete your data. It's linked from Settings and the sign-in page.",
    },
    {
      kind: "new",
      text: "Delete your account and all the study saved in it from Settings → Account, or at versetogether.org/delete-account. You confirm before anything is deleted, and a deletion that stops partway can be finished later.",
    },
    ],
    masterCommit: "1647d51",
    commits: ["02b3e19", "b20083f", "1ffbafd", "1ab52f4", "0b0b8ef", "3eb0a87"],
  },
  {
    version: "2.13.0",
    date: "2026-10-27",
    title: "Your Bibles, feedback and faith tradition",
    items: [
      {
        kind: "new",
        text: "Manage saved Bibles in Settings → Translations and make any saved translation your default Bible for chapter reading. Your choice is saved on this device; removing the default restores the King James Bible.",
        screenshot: {
          src: "/release-notes/2.13.0-translations.webp",
          width: 1600,
          height: 541,
          alt: "Bible translations settings showing Your Bibles, the King James Bible marked Default, and the Add Bible button.",
          caption: "Manage your Bibles and choose the default in Translations.",
        },
      },
      {
        kind: "new",
        text: "Send suggestions, report problems or request features in Settings → Feedback, with no sign-in required. Leave optional contact details if you would like a reply. If sending fails, your message stays in the form so you can try again.",
        screenshot: {
          src: "/release-notes/2.13.0-feedback.webp",
          width: 1600,
          height: 743,
          alt: "The signed-out Feedback section with an empty feedback message, optional contact field and Send feedback button.",
          caption: "Send feedback without signing in, with optional contact details.",
        },
      },
      {
        kind: "new",
        text: "Choose your faith tradition in Settings → Reading. Other denominations keeps Bible reading and your journal while hiding Latter-day Saint scriptures, Come Follow Me, Joseph Smith Translation and study resources. Your choice is saved on this device.",
        screenshot: {
          src: "/release-notes/2.13.0-faith-tradition.webp",
          width: 1270,
          height: 534,
          alt: "Faith tradition settings with Church of Jesus Christ of Latter-day Saints selected and an Other denominations option.",
          caption: "Choose which faith tradition’s content appears on this device.",
        },
      },
    ],
    masterCommit: "2929d8a",
    commits: ["f7db30f", "04b2637", "9592336"],
  },
  {
    version: "2.12.0",
    date: "2026-10-27",
    title: "Unified settings and illustrated release history",
    items: [
      {
        kind: "improved",
        text: "Settings shows one section at a time: your account, reading, study tools or these release notes. Choose one from the pill at the right of the app's header, beside the navigation; on phones and tablets, and in simple mode, the pill sits at the top of the page.",
        screenshot: {
          src: "/release-notes/2.12.0-settings-header.webp",
          width: 1600,
          height: 973,
          alt: "The Settings page. The app's navigation is at the top left and, at the top right of the same header, a pill with Account, Reading, Study tools and Release notes, Reading selected. Below, the Reading section spans the page: a John 1:1–3 preview beside text size, typeface, text width and comparison view controls, with simple mode below.",
          caption: "Settings' sections in the header, with Reading open.",
        },
      },
      {
        kind: "new",
        text: "Set text size, typeface, text width and comparison view in Settings with a live preview, or reset them. The reader's settings menu has the same controls.",
        screenshot: {
          src: "/release-notes/2.12.0-reader-settings.webp",
          width: 816,
          height: 1034,
          alt: "The reader's settings menu open over 1 Nephi 1, with simple mode, text size, typeface, text width, comparison view and a link to all settings.",
          caption: "The same appearance controls in the reader's settings menu.",
        },
      },
      { kind: "new", text: "Release notes show each release's version, with screenshots of what changed." },
    ],
    masterCommit: "e643719",
    commits: ["848fb3d", "4f24599"],
  },
  {
    version: "2.11.0",
    date: "2026-10-27",
    title: "Clearer note links and scripture quotes",
    items: [
      {
        kind: "improved",
        text: "In the reader, a note appears once, as a small Note link at the start of each passage it links to. The passage you were reading when you wrote it no longer counts as a link.",
      },
      { kind: "improved", text: "Verses quoted together in a note are separated by a blank line." },
    ],
    masterCommit: "163cc73",
    commits: ["4a93b63", "c92b364"],
  },
  {
    version: "2.10.0",
    date: "2026-10-27",
    title: "Simpler translations, Explore sections and custom mark colors",
    items: [
      {
        kind: "improved",
        text: "Choosing a Bible translation is simpler, and translations in other languages are easier to find.",
        screenshot: {
          src: "/release-notes/2.10.0-translations.webp",
          width: 1264,
          height: 1126,
          alt: "The Add a Bible screen in the reader: a search field, the language (English) with a Change option, suggested English Bibles each with an Add button, and a link to browse all English Bibles.",
          caption: "Adding a Bible from the reader's settings.",
          currentInterface: true,
        },
      },
      {
        kind: "improved",
        text: "Explore groups study sources into colored, expandable sections and leaves out sections with nothing in them.",
        screenshot: {
          src: "/release-notes/2.10.0-explore.webp",
          width: 1600,
          height: 743,
          alt: "Explore open for the word “commandments” in 1 Nephi 3:7, with a green Study helps section (Bible Dictionary, Guide to the Scriptures, Topical Guide) and a blue Biblical languages section (Hebrew and Greek), beside the chapter with the word selected.",
          caption: "Explore's colored source sections.",
          currentInterface: true,
        },
      },
      {
        kind: "new",
        text: "Pick custom colors for highlights and underlines in quick marks, and preview each mark.",
        screenshot: {
          src: "/release-notes/2.10.0-quick-mark-colors.webp",
          width: 1600,
          height: 567,
          alt: "Quick mark settings: the first preset uses a custom orange color, shown in its preview and its Custom button, above blue and green highlight presets with their color choices.",
          caption: "Quick marks with color previews, now in the Study tools tab.",
          currentInterface: true,
        },
      },
      { kind: "improved", text: "The Joseph Smith Translation reads more simply inline in the Bible." },
    ],
    masterCommit: "54fb2ab",
    commits: ["a7a4e9a", "dd444dd", "ca09d71", "86634f9"],
  },
  {
    version: "2.9.0",
    date: "2026-10-27",
    title: "Joseph Smith Translation, study helps and lesson notes",
    items: [
      {
        kind: "new",
        text: "Read the Joseph Smith Translation inline in the Bible reader.",
        screenshot: {
          src: "/release-notes/2.9.0-jst.webp",
          width: 1600,
          height: 637,
          alt: "Mark 9:42–45 in the Bible reader with the Joseph Smith Translation on: a small “JST 9:40–48” label, JST wording read in place with a dotted underline, and JST verse numbers in small type.",
          caption: "The Joseph Smith Translation inline in the Bible reader.",
          currentInterface: true,
        },
      },
      { kind: "new", text: "Explore adds scripture study helps and Hebrew and Greek definitions." },
      { kind: "new", text: "Preview scripture links from reader resources without leaving the chapter." },
      { kind: "new", text: "Share focused scripture pages." },
      { kind: "new", text: "Add lesson notes and save excerpts of selected text." },
      { kind: "improved", text: "Note backlinks include verse numbers." },
    ],
    masterCommit: "7026160",
    commits: ["68a7223", "aabd340", "7cb8fa9", "91268af", "17e9568", "de64abf"],
  },
  {
    version: "2.8.0",
    date: "2026-10-26",
    title: "Lesson artwork to the page edges",
    items: [
      {
        kind: "improved",
        text: "Come, Follow Me lesson artwork reaches the top and edges of the page.",
        screenshot: {
          src: "/release-notes/2.8.0-lesson-artwork.webp",
          width: 1600,
          height: 1075,
          alt: "The Come, Follow Me lesson for October 19–25, 2026, its painting of a potter's workshop filling the top of the page from edge to edge above the title “Before I Formed Thee in the Belly I Knew Thee”.",
          caption: "A lesson's artwork at the top of its page.",
          currentInterface: true,
        },
      },
    ],
    masterCommit: "68fbbe9",
    commits: ["ba7fb66"],
  },
  {
    version: "2.7.0",
    date: "2026-10-26",
    title: "A steadier reading width",
    items: [
      { kind: "improved", text: "Lesson context stays visible, with a consistent reading width." },
      { kind: "improved", text: "The default scripture reading column is narrower." },
    ],
    masterCommit: "1af9264",
    commits: ["df688d2", "58d65c9"],
  },
  {
    version: "2.6.0",
    date: "2026-10-26",
    title: "Scripture-first Come, Follow Me",
    items: [
      {
        kind: "improved",
        text: "Come, Follow Me lessons put the scriptures first, with expandable lesson context.",
        screenshot: {
          src: "/release-notes/2.6.0-scripture-first.webp",
          width: 1600,
          height: 1598,
          alt: "A Come, Follow Me lesson reading Jeremiah 1: the line “Read the scriptures. Open the context as you go.”, an opened Chapter context panel, then verses 1–3, then a closed Context for verses 1–3 panel.",
          caption: "Scriptures first in a Come, Follow Me lesson.",
          currentInterface: true,
        },
      },
      { kind: "new", text: "Annotate in both Come, Follow Me panes." },
      { kind: "improved", text: "Highlights keep the exact text you selected." },
      { kind: "improved", text: "Logged reading shows as a line in the margin." },
      { kind: "improved", text: "General settings work without signing in." },
    ],
    masterCommit: "1a975e5",
    commits: ["6f50717", "bfa1ce5", "cf17793", "4769b14", "f4cc271"],
  },
  {
    version: "2.5.0",
    date: "2026-10-26",
    title: "Inline verse marks",
    items: [
      {
        kind: "new",
        text: "Mark verses inline with quick marks at the top of the selection menu, and customize the presets.",
        screenshot: {
          src: "/release-notes/2.5.0-quick-marks.webp",
          width: 1600,
          height: 671,
          alt: "1 Nephi 3:7 selected in the reader, with the selection menu above it: a row of quick mark highlight and underline buttons at the top, then New Note, Annotate, Resources, Focus scripture and Copy text.",
          caption: "Quick marks in the selection menu.",
          currentInterface: true,
        },
      },
    ],
    masterCommit: "6faa5e4",
    commits: ["81d1f7e"],
  },
  {
    version: "2.4.0",
    date: "2026-10-25",
    title: "Journal and notes without an account",
    items: [
      { kind: "new", text: "Save notes and study without signing in." },
      {
        kind: "new",
        text: "The journal home page has weekly goals you can edit.",
        screenshot: {
          src: "/release-notes/2.4.0-journal-home.webp",
          width: 1600,
          height: 813,
          alt: "The journal home page without an account: a month calendar, weekly goals to study 5 days and write 3 reflections with an Edit goals link, and a reflection prompt for today.",
          caption: "The journal home page, without signing in.",
          currentInterface: true,
        },
      },
      { kind: "improved", text: "Notes render Markdown, in a more compact note panel." },
      { kind: "improved", text: "Verse resources load each Come, Follow Me lesson's complete insights." },
      { kind: "improved", text: "The Explore dictionary and etymology panel is more polished." },
    ],
    masterCommit: "f379baa",
    commits: ["e8e3b9f", "6130649", "d966f3e", "5be17c0", "d7d86a6", "b0b0707"],
  },
  {
    version: "2.3.0",
    date: "2026-10-25",
    title: "One journal on mobile and desktop",
    items: [
      { kind: "improved", text: "Journal notes and reading entries work the same on mobile and desktop, with notes beside Log on mobile." },
      { kind: "new", text: "Delete a note, with a confirmation first." },
      { kind: "improved", text: "Scripture selection tools are more polished, with direct links to a focused verse." },
      { kind: "improved", text: "The Come, Follow Me header has expanding icon controls." },
      { kind: "improved", text: "Account settings are simpler." },
      { kind: "new", text: "The October 26 Come, Follow Me guide, pairing scriptures from more than one book." },
    ],
    masterCommit: "4d68d54",
    commits: ["7abe450", "a481bce", "812ecc7", "5ee9132", "c29c96d", "4d7e404", "40601af", "ed29b66", "6e1ae94", "f5542b0"],
  },
  {
    version: "2.2.0",
    date: "2026-10-25",
    title: "Google sign-in and book artwork",
    items: [
      { kind: "new", text: "Sign in directly with Google." },
      {
        kind: "new",
        text: "Scripture books have artwork, colored by section.",
        screenshot: {
          src: "/release-notes/2.2.0-book-artwork.webp",
          width: 1600,
          height: 695,
          alt: "Book of Mormon books in Browse, each card with a painting: green-toned art for the small plates (1 Nephi to Omni) and warm orange art for Mormon's record (Words of Mormon to 4 Nephi).",
          caption: "Book artwork in Browse.",
          currentInterface: true,
        },
      },
      { kind: "improved", text: "Reading log and notes share one panel in the reader." },
      { kind: "improved", text: "A guide's Contents and Log stay in the header at every screen size." },
    ],
    masterCommit: "8bb840c",
    commits: ["b4b7191", "61ebef2", "10c1936", "c179eba", "e929412"],
  },
  {
    version: "2.1.0",
    date: "2026-10-24",
    title: "Floating navigation, faster browsing and the journal",
    items: [
      { kind: "new", text: "Keep journal notes and a reading history, linked from Come, Follow Me." },
      {
        kind: "improved",
        text: "Navigation is one collapsible floating bar, and Browse cards are illustrated with coordinated artwork.",
        screenshot: {
          src: "/release-notes/2.1.0-browse.webp",
          width: 1600,
          height: 779,
          alt: "The Browse page under the floating navigation bar and search field, with illustrated cards for this week's Come, Follow Me reading, the journal and each volume of scripture.",
          caption: "Floating navigation and illustrated Browse cards.",
          currentInterface: true,
        },
      },
      { kind: "improved", text: "Scripture browsing works from local data: chapters open at once and their text fades in." },
      { kind: "improved", text: "Search and page controls live in the floating header." },
      { kind: "improved", text: "Come, Follow Me opens at this week's lesson, with a cover card for each week." },
    ],
    masterCommit: "a977f5d",
    commits: ["d325f68", "c2d491d", "23a571c", "29d9721", "52be91e", "0065b4c", "01261ee", "37abbc0", "3e50145", "d2de70d", "9cbcae9"],
  },
  {
    version: "2.0.0",
    date: "2026-10-23",
    since: "2026-09-25",
    title: "Version 2: the Marker redesign",
    items: [
      { kind: "improved", text: "A new look throughout: a paper grid, ink borders, offset shadows and new typefaces." },
      { kind: "new", text: "Study plans, with reading progress in the reader and a plan builder." },
      { kind: "new", text: "Simple mode hides study tools so only the text remains." },
      { kind: "new", text: "Choose a text width for the reader, and share a passage by link." },
      { kind: "improved", text: "Notes moved to a Notebook panel in the reader and a three-column Notes page." },
      { kind: "new", text: "Study each Come, Follow Me lesson beside the scriptures it covers." },
      { kind: "improved", text: "Reader navigation is simpler, with chapter progress in the reader's settings." },
    ],
    masterCommit: "5f27da5",
    commits: ["d65680e", "c662a30", "27a4595", "d475a1d", "994cb4d", "721e165", "173c3fd", "a30c9bf", "fd5b0b5", "7cd297d"],
  },
];

/** The version master serves: the newest release. Matches package.json (npm run release:check). */
export const CURRENT_VERSION = RELEASES[0].version;

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** "October 27, 2026": the same on the server and in every time zone. */
export function formatReleaseDate(date: string): string {
  return DATE_FORMAT.format(new Date(`${date}T00:00:00Z`));
}
