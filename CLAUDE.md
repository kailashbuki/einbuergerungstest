# CLAUDE.md

Study app for the German citizenship test, live at **https://einbt.de** (GitHub Pages, repo
`kailashbuki/einbuergerungstest`). React 19 + Vite + Tailwind 3 + zustand; progress in IndexedDB, optional
Google sign-in sync via Firebase. Read README.md for architecture, data provenance, sync semantics and deployment;
this file is the short list of rules and habits that are not obvious from the code.

## Rules that protect real users

- **Never lose anyone's progress.** No change may reset, drop or overwrite stored progress, mocks, sessions,
  notes or settings. Storage changes go through a migration in `src/lib/db/migrations.ts` with tests, and are
  called out explicitly in the change description. `resetAll`, `deleteDb`, `replaceProgressDoc` are only for
  tests and the user-initiated reset/delete flows.
- Never touch a real browser profile's IndexedDB or real Firestore data. Screenshots and manual checks run in an
  isolated headless browser (Playwright + chrome-headless-shell) against
  `npx vite preview --host 127.0.0.1 --port 4791 --strictPort`, seeding data inside that throwaway profile only.
- Account deletion must delete the Firestore document before the auth record (see `firestore.rules`), or the
  data becomes unreachable.
- Never commit secrets. The Gemini key (`GEMINI_API_KEY`) is used only in the `translate` job of
  `catalogue-watch.yml`, which runs no npm code; keep it that way.

## Checks before every commit

```
npx tsc -b
npx vitest run            # ~1000 tests
npm run lint:i18n
npm run build
npx prettier --single-quote --print-width 120 --write <touched files>
```

New tests are mutation-tested: plant a defect, confirm a test fails, restore, and report the tally. Use `mktemp`
for backups and scratch files (parallel agents once swapped files through a shared fixed path).

## Deploying

The owner approves each deploy ("deploy" / "yes"); never push to `main` without it. Work happens on
`feat/learn-tab`; deploy by fast-forwarding `main` (`git push origin <sha>:main` works when `main` is an
ancestor), then `gh run watch` the "Deploy to GitHub Pages" run and confirm the live bundle on einbt.de contains
the short sha (`VITE_BUILD_ID`). `WEB_BASE_PATH` is `/` (`src/config/target.ts`); deep links are served by
`404.html`, so only files that exist in `dist/` return HTTP 200.

## Conventions

- **UI strings**: 8 locales in `src/i18n/ui.{de,en,ar,fr,hi,ru,tr,uk}.json`. Every key in all 8. Edit them with
  Python (`json.dumps(d, ensure_ascii=False, indent=2) + '\n'`), not by hand. Arabic is RTL: use logical
  `ms-/me-/start/end` classes. German study screens use "du"; About, legal and support texts are formal and
  impersonal.
- **Legal texts** (`src/legal/texts.tsx`, German binding + English) list every service that receives data
  (GitHub Pages, GoatCounter, Firebase, Web3Forms, browser TTS, PayPal). Adding or removing such a feature means
  updating both texts and `LEGAL.updated` in `src/config/legal.ts`.
- **Analytics**: GoatCounter, cookieless, production on einbt.de only, skipped for DNT/GPC; paths are sanitised
  in `src/lib/analytics.ts` (new routes must be added to the known list).
- **Feedback** goes through Web3Forms (`src/lib/feedback.ts`, public access key by design) with a mailto/webmail
  fallback (`ReportAction`).
- **Donation**: only as a thank-you on the review of the latest passed mock while the verdict is "Very likely to
  pass" (`Review.tsx`), plus a permanent link in Settings → About. Never on the dashboard or mid-study.
- **SEO**: static, JS-free pages (`/fragen/`, `/fragen/<land>/`, `/en/questions/`) and `sitemap.xml` are
  generated at build time by `src/seo/staticPages.ts` via a Vite plugin; the service worker must not answer
  those paths. `public/robots.txt` allows search engines and blocks AI-training crawlers. einbt.de is verified
  in Google Search Console and Bing via Namecheap DNS records (TXT on `@`, a Bing CNAME) that must stay.
- Licence: AGPL-3.0-or-later for app code (earlier commits MIT); upstream data notice in `NOTICE`.

## Known open items

- iOS app: Capacitor shell exists, no `ios/` folder yet; blocked on Xcode/CocoaPods/Apple enrolment, and needs
  Sign in with Apple alongside Google.
- Firebase console state the repo cannot record: deployed rules vs `firestore.rules`, OAuth consent mode, API
  key restrictions, authorized domains (einbt.de, www.einbt.de).
