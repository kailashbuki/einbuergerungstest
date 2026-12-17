# Einbürgerungstest

A mobile-first, offline-first study app for the German naturalization test
(Einbürgerungstest). Static PWA — no backend required.

**Live:** https://einbt.de (the old address,
`kailashbuki.github.io/einbuergerungstest/`, redirects there)

- All **16 Bundesländer**. The active deck is always **310 questions**: the 300
  federal questions plus the 10 for your selected state.
- **Recall-first** study: you commit to an answer before the options can help
  you, with a three-step hint escalation instead of an instant reveal.
- **Local-first.** IndexedDB is the single source of truth. Everything works
  with no account, no network and no cloud. Sync is strictly an optional
  upgrade (see [Firebase sync](#firebase-sync-optional)).
- **Mock exams** in the official format (33 questions, 60 minutes, 17 to pass)
  and a dashboard that estimates whether you would pass today.
- **8 interface languages** and **7 question-translation languages**, chosen
  independently — you can read the interface in English while the questions are
  translated into Arabic.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173/
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | `tsc -b` then production build into `dist/` |
| `npm run build:native` | Same, for the mobile shell, into `dist-native/` — see [MOBILE.md](MOBILE.md) |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run cap:sync` | Build native, then copy assets and plugins into the Capacitor projects |
| `npm run cap:ios` | The same, then open Xcode |
| `npm test` | Full Vitest suite (single run) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint:i18n` | Key parity, empty values, placeholder parity across all locale and translation files |
| `npm run build:questions` | Regenerate `src/data/questions.json` and mirror question images from upstream |
| `npm run build:questions:offline` | Same, from the local cache, with no network access |
| `npm run verify:questions` | Check the dataset against the BAMF's PDF and Online-Testcenter (`-- --refresh` to re-download) |
| `npm run watch:catalogue` | Compare a fresh verification with what is committed (used by the weekly workflow) |

### The translation bundles are a one-time seed, not a build output

`src/data/i18n/questions.<lang>.json` are the only files in this repo that the
generator will **not** rewrite. They were machine-seeded once and then
hand-repaired — several thousand lines of corrections for split sentences,
mistranslated legal terms and inverted negations, none of which the generator
knows how to reproduce. Regenerating them silently reverts all of that.

So `npm run build:questions` **skips** any translation bundle that already exists
and says so. Everything else (`questions.json`, images, the verification report)
is still fully reproducible on every run. To seed a genuinely new language, or to
knowingly discard the repairs:

```bash
npx tsx scripts/build-questions.ts --seed-translations
```

Only pass that flag if you intend to overwrite hand-edited text.

## The base path lives in exactly one place

`src/config/target.ts` owns both values; `src/config/paths.ts` picks one based on
what is being built:

```ts
export const WEB_BASE_PATH = '/';    // the root of einbt.de
export const NATIVE_BASE_PATH = '/'; // Capacitor WebView root
```

`BASE_PATH` from `src/config/paths.ts` is imported by **`vite.config.ts`** (as
Vite's `base`, and as the PWA manifest's `id` / `start_url` / `scope`) and by
**`src/App.tsx`** (as the router's `basename`). `asset(path)` in the same module
is the only correct way to build a URL for anything under `public/`.

The site is served at the root of its custom domain, so `WEB_BASE_PATH` is `'/'`.
If you fork this to a GitHub Pages project site without a custom domain, set it
to `'/<repo-name>/'` and change nothing else. Do not hardcode the path anywhere.

`vite.config.ts` deliberately does *not* import `paths.ts`: it runs in Node,
where `import.meta.env` does not exist. It reads `process.env.VITE_TARGET` and
calls the same pure functions from `target.ts`, so the two sides cannot disagree
about which target is being built.

## Architecture

```
src/
  config/target.ts     web vs. native: the only module that knows mobile exists
  config/paths.ts      BASE_PATH + asset() — the one source of truth for URLs
  data/                Generated dataset: questions.json (460), states.ts (16),
                       curriculum.json, i18n/questions.<lang>.json (7 files)
  i18n/                UI strings ui.<lang>.json (8 files), locale metadata,
                       per-block direction helpers, useT()
  lib/                 Pure engine: scheduler (SM-2-lite), mastery buckets,
                       readiness, deck derivation, mock exam, progress model
  lib/db/              IndexedDB: versioned schema + named migrations, outbox,
                       snapshots, export/import
  lib/sync/            SyncAdapter interface, `noop` and `firestore` adapters,
                       merge.ts (merge-not-overwrite), googleAuth.ts (popup on
                       the web, native SDK in a WebView)
  store/               Zustand store — the ONLY write path from UI to storage
  components/          Shared UI
  routes/              Screens (all lazy-loaded)
scripts/               build-questions.ts (dataset + PATCHES), verify-questions.ts
                       and official-answers.ts (check against the BAMF),
                       watch-catalogue.ts, propose-patches.ts and
                       translate-changes.mjs (weekly watch), lint-i18n.ts
```

Three rules the codebase enforces, each documented at the top of the relevant
module:

1. **No component touches `src/lib/db/*` directly.** Every mutation goes through
   a store action, which writes to IndexedDB, enqueues an outbox mutation for
   sync, and updates the in-memory snapshot — in one place, so disk, memory and
   the sync queue cannot drift apart.
2. **IndexedDB is the source of truth**; the store is a cache of it.
3. **Progress is keyed by question id and is never scoped by the active state.**
   That is precisely why switching Bundesland is lossless: federal progress is
   shared by definition, and the previous state's rows simply stop being in the
   active deck without being touched. Switching Baden-Württemberg → Bayern →
   Baden-Württemberg restores the original progress intact; there is a test for
   exactly that in `src/store/index.test.ts`.

### Localization

Two independent settings: the **interface locale** (8: de, en, tr, ru, fr, ar,
uk, hi) and the **translation locale** (7: the same minus German, plus an
explicit *off — German only*). German is the source language and is never a
translation target.

`dir` is applied **per block, not per document**. `applyDocumentDir()` sets
`<html dir>` from the *interface* locale only; a translation block carries its
own `dir`, `lang` and font class. An English (LTR) interface showing an Arabic
(RTL) translation is the case that breaks naive implementations, and it is
covered by a test. All mirroring uses logical CSS properties
(`margin-inline-start`, `text-start`, …) — never `left`/`right`.

Non-Latin fonts are **self-hosted subsets** in `public/fonts/` (Noto Naskh
Arabic, Noto Sans Devanagari). There is deliberately **no Google Fonts CDN**:
an offline-first app must render Arabic and Devanagari with no network.

The 7 question-translation bundles and the 7 non-English UI bundles are
**lazy-loaded** — one dynamic `import()` per language — and are explicitly
excluded from the service worker's precache manifest, then runtime-cached
`CacheFirst` the first time they are used. Nobody downloads 14 language bundles
to study in one language. See `LAZY_I18N_GLOB_IGNORES` in `vite.config.ts`.

### What the service worker precaches — and what it deliberately does not

A first visit downloads roughly **1.4 MB across 45 precached entries**: the app
shell, the full 460-question German dataset, the English UI strings, the icons and
the two self-hosted webfonts. That is everything needed to open the app cold and
study the 417 text-only questions with no network at all.

Three groups are deliberately **kept out of the precache manifest** and fetched on
demand instead, each with its own `CacheFirst` runtime rule so that whatever a user
actually reaches still works offline afterwards. See `DEFERRED_GLOB_IGNORES` in
`vite.config.ts`.

| Deferred | Size | Why |
|---|---|---|
| 42 question images | ~4.6 MB | They serve 43 of 460 questions (one image is shared). Precaching them made a first visit 6.5 MB. |
| Firebase SDK | ~715 KB | Sync is optional and ships switched off. Nobody should pay for a feature they never enable. |
| 14 lazy i18n bundles | ~1.5 MB | One or two languages get used, not all 14. |

**The honest tradeoff:** a picture question reached for the very first time while
offline shows no image. Once seen on any connection it is cached for a year. This
was chosen over the alternative — a 6.5 MB unprompted download on mobile data,
before the user has answered a single question. The Firebase SDK is additionally
forced into one predictably-named chunk (`manualChunks`) purely so the service
worker has something globbable to exclude.

## Firebase sync (optional)

**The app is fully functional without an account.** Sign-in is offered, never
required, and progress only syncs for a signed-in user. Sync only ever adds
cross-device continuity on top of a complete local app.

`src/lib/firebase.ts` holds the config of this site's Firebase project
(`einbuergerungstest-2225f`). With placeholder values (any field set to the
sentinel `'TODO(user)'`) the app uses the `noop` adapter instead: no network
calls, no errors, and no sign-in offered. To run a fork against your own project:

1. Go to https://console.firebase.google.com/ and **Add project** (Google
   Analytics is not needed).
2. In the project, click the **web** icon (`</>`) under *Get started by adding
   Firebase to your app*, register an app (any nickname), and **skip** the
   "Add Firebase SDK" step — the SDK is already a dependency here.
3. Copy the config object shown under **Project settings → General → Your apps
   → SDK setup and configuration → Config**.
4. Paste those six values over the placeholders in `src/lib/firebase.ts`:
   `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`,
   `appId`. `isFirebaseConfigured()` flips to `true` once all six are real.
5. **Authentication → Get started → Sign-in method → Google → Enable.**
6. **Authentication → Settings → Authorized domains → Add domain.** Add
   your site's domain (here `einbt.de` and `www.einbt.de`). **Google sign-in will not work in
   production until you do this** — `localhost` is authorized by default, so it
   is easy to miss this and only discover it after deploying.
7. **Firestore Database → Create database.** Pick a region near you. Start in
   *production mode* (locked), then publish the rules from `firestore.rules` in
   this repo — either paste them into **Firestore → Rules** or deploy with the
   Firebase CLI. The rules restrict every document to its own signed-in owner.

> **Re-publish the rules whenever `firestore.rules` changes.** Nothing in the
> build or deploy pipeline pushes them for you, so the live rules can silently
> drift behind the repo. In particular the rules now grant `delete` on a user's
> own document, which **Settings → Delete your account** depends on: against an
> older published copy that denied it, the deletion fails with a
> permission error and the account survives.

### Are those keys secret?

No. Firebase **web** config values are client identifiers, not credentials —
they are visible to anyone who opens the app in a browser, by design. The actual
security boundary is the Firestore/Auth rules, enforced server-side. That is why
this file is committed rather than kept in `.env`. Do not put anything that *is*
a secret (a service-account JSON, an admin key, an API secret) in this
repository.

### Sync semantics

Merge, never overwrite. Two devices that have both been used offline must both
keep everything: counters take the maximum, per-question fields resolve
last-write-wins by `updatedAt` with deliberately conservative tie-breaks,
collections union by id, badges keep the **earliest** earn time, and settings are
taken wholesale from whichever side has the later `settings.updatedAt`. The
merge is commutative and idempotent, with property tests asserting both. See
`src/lib/sync/merge.ts` and its tests, which include two-device divergence cases
proving no progress is ever lost.

## Visitor analytics

The live site counts visits anonymously with [GoatCounter](https://www.goatcounter.com)
(dashboard: https://einbt.goatcounter.com). `src/lib/analytics.ts` sends, per
screen, only the screen's path (ids replaced, query dropped), on the first screen
the referring site's origin, and the screen size; GoatCounter adds country and
browser from the request. No cookies or local storage, no third-party script,
nothing about answers or progress. It counts only on `einbt.de`, in production,
outside the native app, and not when the browser sends Global Privacy Control
or Do Not Track. Settings → About says the same to users.

## Problem reports

**Send feedback** (Settings → About) and **Report this question** (under every
answered question and in the mock review; never during the mock exam itself)
open an in-app form: a message, an optional reply address, Send. GitHub Pages
cannot send email, so `src/lib/feedback.ts` posts it to
[Web3Forms](https://web3forms.com), which emails it to the maintainer. Its
access key is public by design (it can only deliver to the maintainer's
address; set *Allowed domains* to `einbt.de` in the Web3Forms dashboard).
Attached below the message: what it is about (question id and text) and the
deploy's commit (`VITE_BUILD_ID`, set by `deploy.yml`), languages, Bundesland,
screen size and browser; never answers or progress. If sending fails, the form
keeps the text and offers it by email (`mailto:`, Gmail, Outlook or copied).
The error screen uses that email route directly, since it must work when the
app itself is broken.

## Testing

```bash
npm test
```

Unit tests are mandatory for the scheduler, mastery buckets, readiness scoring,
the IndexedDB migrations, and the merge logic. A few things worth knowing before
you add tests:

- **jsdom has no IndexedDB.** Any test file that touches the store or the
  database must have `import 'fake-indexeddb/auto';` as its **first** import,
  before anything that might open a database. `src/store/index.test.ts` shows
  the canonical `freshStore()` reset pattern (close, delete, reset the Zustand
  singleton, rehydrate) — copy it rather than inventing another one.
- Prove persistence, not memory. Where a test claims something was saved, it
  drops the in-memory copy and calls `reloadFromDb()`.

## Data provenance and known gaps

Be honest with yourself about what this dataset is before you trust it for a
real exam.

`src/data/questions.json` holds 460 records: `F001`–`F300` (federal) and
`BW01`–`BW10` … for each of the 16 states. It is **generated** by
`scripts/build-questions.ts` — do not hand-edit it. Corrections belong in that
script's `PATCHES` table, which is guarded by a content fingerprint so a patch
can never silently mis-apply if upstream text shifts.

`scripts/verify-questions.ts` checks the dataset against the BAMF's own two
sources; its output is `src/data/verification-report.json`. What it found:

- **Question and option text is verified against the official PDF catalogue.**
- **Correct answers are verified against the BAMF's Online-Testcenter**
  (oet.bamf.de), which marks the right option on every question page; the PDF
  itself has no answer key (all 1800 checkboxes are the same empty glyph). An
  answer is only used where the Testcenter lists the same four options as the
  PDF for that Aufgabe. All 460 answers match it.
- **Our `number` field is a dataset index, not the official *Aufgabe* number.**
  The federal ordering is a full permutation of the catalogue's. No screen
  claims "question 42 of the official catalogue", and none should.
- **36 picture questions depend on our images.** Their answer is a panel number
  ("Bild 1"); the number is the official one, but it is only right if our
  bundled images show the panels in the official order, which nothing checks.
- **Time-sensitive answers** (the current Bundeskanzler) are covered by the
  weekly watch below: the Testcenter is updated by the BAMF when they change.
- Three places keep **our** wording over the catalogue's on purpose:
  `F179.a` (the catalogue itself misspells *Niedersachsen*), and `BB07.c` /
  `HE07.a`, where the catalogue prints a bare "Brandenburg." / "Frankfurt." that
  is ambiguous with the state of the same name and with Frankfurt (Oder).

Other known gaps:

- **No per-state coat of arms.** `src/data/states.ts` has a `wappen` field, but
  it points at the exam's *composite* illustration for that state's "which coat
  of arms belongs to …" question — a 4-up grid of four different states' arms.
  Rendering it per state would show four wrong emblems, so `StatePicker` shows
  the ISO code instead. Fixing this needs 16 properly licensed single-emblem
  assets, which are not in the dataset.
- The 261 gender-doublet word-order differences between our text and the 2025
  catalogue (we are masculine-first, it is feminine-first) are a deliberate
  non-fix: cosmetic, and a bulk rewrite of German text is far likelier to
  introduce a defect than to fix one.

### Keeping the questions current

`.github/workflows/catalogue-watch.yml` runs every Monday (and on demand). It
fetches both official sources, re-runs the verifier, and compares the result
with what is committed: `scripts/watch-catalogue.ts` diffs the Testcenter's
answers Aufgabe by Aufgabe against `scripts/data/official-answers.json`, checks
the PDF's fingerprint, and flags any of our answers that no longer matches the
official one. On a change it opens (or comments on) an issue labelled
`catalogue-watch`; if the sources cannot be read at all, it opens one saying so.

When a question's wording or answer changed, it also opens a **draft pull
request** (linked from the issue) on a `catalogue-watch/<run>` branch:
`scripts/propose-patches.ts` appends one `PATCHES` entry per changed question
to `scripts/build-questions.ts` (official wording from the PDF, answer from the
Testcenter; the three deliberate wordings above are never proposed), the
dataset is rebuilt and re-verified, the answer snapshot is accepted, and
`scripts/translate-changes.mjs` has Gemini draft the changed fields in all seven
languages (only those fields; explanations are never rewritten). New questions
and removals still need a hand-written change. Nothing is merged or deployed
automatically: review the draft, mark it ready, merge.

One-time setup for the pull requests (done for this repository):

- **Settings → Actions → General → Workflow permissions**: tick *Allow GitHub
  Actions to create and approve pull requests*.
- **Settings → Secrets and variables → Actions**: add `GEMINI_API_KEY` (a free
  key from Google AI Studio). Optionally set the variable `GEMINI_MODEL`
  (default `gemini-2.5-flash`). Without the key the PR still opens, listing the
  translations it could not draft. Only public catalogue text is sent; on the
  free tier Google may use prompts to improve its products.

There is no pull-request CI here: the tests run in `deploy.yml` when the change
is merged to `main`, before anything is published. Run `npm test` on the branch
first if you want them earlier.

To do the same by hand after a reviewed update: `npm run verify:questions -- --refresh`,
then `npm run watch:catalogue -- --accept`, and commit the snapshot with the
report. GitHub pauses scheduled workflows after 60 days without commits;
re-enable it in the Actions tab if that happens.

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which runs the tests
and the i18n lint, builds, copies `index.html` to `404.html` (GitHub Pages has
no SPA rewrite rule, so deep links need this on a first visit, before the
service worker exists), and publishes to Pages.

Pages must be set to the **GitHub Actions** source once:

```bash
gh api -X POST repos/kailashbuki/einbuergerungstest/pages -f build_type=workflow
```

The repository must be **public** for Pages on a free account.

The custom domain `einbt.de` is set on the Pages site (Settings → Pages →
Custom domain, with **Enforce HTTPS**). Its DNS at Namecheap: four `A` records
for `@` (185.199.108–111.153), four `AAAA` (2606:50c0:8000–8003::153) and a
`CNAME` `www` → `kailashbuki.github.io.`; the domain is verified for the
account (profile Settings → Pages) so no one else can claim it.

## License and attribution

The application code is licensed under the **GNU Affero General Public License,
version 3 or later** (AGPL-3.0-or-later) — see [`LICENSE`](LICENSE). You may
use, study, change and share it; if you run a modified version as a website or
app, you must offer its users the source code of that version under the same
license. Commits before the license change were published under the MIT License
and remain available under it.

That covers the code written here and nothing else. Everything the app
redistributes but did not author keeps its own terms, and all of it is recorded
in [`NOTICE`](NOTICE):

- **Questions and translations** — derived from the MIT-licensed
  [`leben-in-deutschland-scrapper`](https://github.com/leben-in-deutschland/leben-in-deutschland-scrapper)
  dataset, whose copyright notice `NOTICE` reproduces in full.
- **Original source** — the official BAMF *Gesamtfragenkatalog "Leben in
  Deutschland"*, cited as the source-attribution duty for an official German
  work (§ 5 (2) UrhG) requires. The 43 images in `public/img/` are that
  catalogue's illustrations (42 files for 43 questions), mirrored locally.
- **Webfonts** — Noto Naskh Arabic and Noto Sans Devanagari, under the SIL Open
  Font License 1.1. The full text ships with the fonts in
  [`public/fonts/OFL.txt`](public/fonts/OFL.txt), so it reaches `dist/` on every
  build rather than living only in the repo.

**Not official.** This is an independent study aid with no affiliation to, and
no endorsement from, the BAMF or any German federal or state authority. Only the
official catalogue and the responsible authority are binding. The same statement
is shown in the app itself, under Settings → About, because that is where a user
will actually see it.
