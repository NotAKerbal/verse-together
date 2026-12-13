# Installable web app

The website can be installed as an app (a progressive web app) on Android, iOS, ChromeOS, Windows, macOS and Linux.
Installed, it opens on the library in its own window, without the browser's address bar, and keeps working for pages
already opened when the connection drops.

## Pieces

Browser tabs start with the current scripture reference or section and put Verse Together last. Most pages use
route metadata. Browse, Settings and daily study render their own title so it follows changes within the page.
Journal and Search keep personal note titles and search terms out of the tab. The installed app keeps its name.

| Piece | File |
| --- | --- |
| Manifest (`/manifest.webmanifest`): name, `standalone` display, start at `/browse`, colours, icons, shortcuts | `src/app/manifest.ts` |
| Theme colour per light and dark, `viewport-fit=cover`, Apple home-screen tags | `viewport` and `metadata` in `src/app/layout.tsx` |
| Light and dark background colours shared by the manifest and viewport | `src/lib/appChrome.ts` |
| Service worker | `public/sw.js`, served with `no-cache` by `headers()` in `next.config.ts` |
| Registration, and capturing the browser's install prompt | `src/components/ServiceWorkerRegistration.tsx`, `src/lib/installPrompt.ts` |
| Offline page, a self-contained static file | `public/offline.html` |
| "Install app" card in Settings → Account | `src/features/settings/InstallAppCard.tsx` |
| Tests for the manifest and the service worker | `tests/installableWebApp.test.ts` |

The manifest's colours must match `--background` in `src/app/globals.css` for light and dark. The manifest takes a
single colour, so it uses the light one; the `theme-color` tags follow the device's setting.

The icons are the light exports in `public/brand/icons/light`. The 512px icon is also listed as `maskable`: its
cream background fills the square and the mark sits inside the maskable safe zone (the central circle of 80% of
the width), so Android's round and squircle masks don't clip it.

## Service worker

Registered only in production builds (`next build` and Vercel). In `next dev` the registration component removes any
service worker left from an earlier production run on the same origin, so development always sees fresh files.

### Which pages are kept

Only public reader pages are kept for offline use, and only these paths:

- `/browse` and everything under it down to a chapter (`/browse/<volume>/<book>/<chapter>`)
- `/come-follow-me` and a week's lesson (`/come-follow-me/<weekStart>`)
- `/notes` and `/notes/library`

Their server-rendered HTML holds nothing about the viewer: notes, marks and the account load in the browser from
device storage or Convex. Every other page (sign-in, password reset, account, journal sharing, search, guides, the
resource manager) is never stored. A kept page's address is its path plus only its `translation` and `compare`
values, and the stored HTML is always fetched from that clean address, so tokens or tracking values in a URL never
reach the cache, not even inside Next's inline router data. `?v=21` opens the same kept chapter.

A Bible chapter's text follows the default-Bible cookie. Offline, a kept chapter shows the Bible that was the default
when it was kept; online it is always fetched fresh.

### How pages are kept

- **Full page loads** (opening the app, a typed or shared link, a reload) are network first, with navigation preload.
  A kept path's response is stored when the address is already clean; otherwise the worker fetches the clean
  address separately and stores that.
- **In-app navigation** (the reader's next and previous chapter, links) goes through Next's router, whose payloads
  the worker doesn't touch. After each route change, including a change of only the query (turning a comparison
  on or off), `ServiceWorkerRegistration` posts
  `{ type: "cache-page", url }` to the worker when the browser is idle, and the worker fetches that page's HTML
  from its clean address and stores it. Pages visited before a worker controls the tab (a first visit) are queued,
  up to 20, and sent with the current page when the worker takes control. A page stored
  in the last ten minutes isn't fetched again, but each newly visited reader page costs one extra HTML request.
- **With each stored page**, the worker reads the HTML for the build files it names (`/_next/static/...` scripts,
  styles and fonts, including the chunks listed in Next's inline router data) and stores any it doesn't have, so the
  page can start offline. The page itself is written only once every one of those files is in the cache, in a
  single write that replaces any earlier copy, and it records the files it needs in an `x-vt-build-files` header.
  If a file fails to download or write, the page isn't written: an earlier complete copy stays, and the next visit
  tries again. Page writes and build-cache trims in one worker run one at a time, so a trim can't remove a file a
  page being stored has just checked for. Build files are cached by path alone, so a deployment query such as
  `?dpl=…` still finds them.
- **The start page** (`/browse`, the manifest's `start_url`) is reported by the app whenever a worker takes control
  of the tab, so the worker that is now active stores it (never a worker still installing beside an older one). It
  is refreshed like any other page, and the page limit never removes it. Once it has been stored, the installed app
  opens offline; if every attempt so far has failed (no connection right after installing), an offline launch shows
  the offline page until a later visit stores it.
- **Trimming** never removes a build file that a kept page records as needed, so a kept page always has its files.
  The build cache aims for 800 entries in total, but goes over that when kept pages need more files than that.
  Nothing is deleted and rewritten in place, so an old and a new worker storing pages at the same time can't undo
  each other's copies.

### Caches

| Cache | Holds | Strategy | Limit |
| --- | --- | --- | --- |
| `vt-shell-v1` | `/offline.html`, the manifest, the 192px icons | Stored on install | none |
| `vt-pages-v1` | Kept reader pages, and `/browse` | Network first; offline fallback | newest 60, plus `/browse` |
| `vt-build-v1` | `/_next/static/*` (content-hashed) | Cache first | 800 in total, more only when kept pages need more |
| `vt-media-v1` | Other images and fonts, `/_next/image` | Stale while revalidate | newest 200 |

Not handled at all, so straight to the network: `/api/*` (including the Better Auth proxy and its OAuth callbacks),
non-GET requests, `Range` requests, other origins (Convex, HelloAO, Google) and Next router payloads (`RSC: 1`).

Offline, a page that isn't kept redirects to `/offline.html?from=<path>`: a kept-path page's clean address, or only
the path for any other page, so a token in the URL isn't copied into the offline page's address. An in-app link to
such a page fails in the router, which then does a full page load and gets the same redirect. The offline page's "Try
again" button, and the `online` event, return to `from` when it resolves to this site, otherwise to `/browse`.

The offline page is plain HTML with its own inline styles and script, not a Next page: a Next page needs its
JavaScript chunks to hydrate and would crash offline without them. Its colours copy `--background`, `--foreground`,
`--foreground-muted`, `--surface-button` and `--surface-border` from `src/app/globals.css` for light and dark; keep
them in step.

Bundled scripture text isn't cached by the worker: the reader already stores it in IndexedDB
(`src/lib/browserScriptureStorage.ts`). Study kept on the device (`docs/device-study.md`) stays in browser storage as
before; the worker never stores API responses or anything from Convex.

### Deploys

The worker file is served with `no-cache`, a new worker calls `skipWaiting` and `clients.claim`, and pages are network
first, so the next online visit after a deploy loads the new build. Build files from earlier builds stay in
`vt-build-v1` while a kept page still needs them, and otherwise until the 800-entry limit pushes them out, so kept
pages and tabs opened before the deploy keep loading their own chunks. Online, an old tab that needs a chunk the cache
doesn't have depends on Vercel still serving the older deployment's files, as it did before the worker.

Changing `CACHE_VERSION` in `public/sw.js` deletes every `vt-` cache on activation, including older builds' chunks;
open tabs from an older build then need the network for any chunk they haven't loaded. Do it only to discard stored
content that is wrong.

## Screen edges

`viewport-fit=cover` lets the page reach the screen edges on phones with a notch or home indicator, so the layout
adds the safe-area insets itself: `.app-body` pads its sides by `env(safe-area-inset-left/right)`, the fixed header
uses `--fixed-gutter` (the shell gutter or the inset, whichever is larger), and the bottom navigation and the page's
bottom padding add `env(safe-area-inset-bottom)`.

## Installing

- **Android (Chrome, Edge, Samsung Internet), desktop Chrome and Edge:** the browser offers to install; Settings →
  Account also shows an "Install app" card with an Install button whenever the browser has an install prompt ready.
- **iOS and iPadOS:** Share → Add to Home Screen. The Settings card shows that instruction on Apple touch devices.
- The card is hidden once the site runs as an installed app, and on browsers that offer neither.

On iOS a Home Screen app has its own storage, separate from Safari's: study kept on the device in Safari doesn't
appear in the installed app. Signing in brings synced study across. Android and desktop installs share the
browser's storage.

## Checking

- `npx vitest run tests/installableWebApp.test.ts`.
- `npm run build && npx next start -p 3123`, then in Chrome DevTools → Application: the manifest shows no
  installability errors and the service worker is activated. Open a chapter, go to the next chapter with the
  reader's control, then go offline (or stop the server): both chapters reload with their text, while a chapter not
  yet opened shows the offline page.
