// Plain-HTML pages for search engines, generated at build time.
//
// The app itself is a client-rendered SPA: what a crawler fetches for any URL is
// an empty `<div id="root">`, and every route but `/` is served by GitHub Pages'
// `404.html` with HTTP status 404. Neither can rank. These pages are real files
// in `dist/` (so they return 200), carry their whole text in the HTML, and need
// no JavaScript. They are what someone searching for "Einbürgerungstest Fragen"
// can land on; each one links into the app at `/`.
//
// Everything here is a pure function of the question catalogue, so it is unit
// tested like any other module and `vite.config.ts` only has to call it.
//
// Imports are relative, not `@/`: `vite.config.ts` loads this file in Node,
// where the alias does not exist.

import { STATES, type State, type StateCode } from '../data/states';
import type { OptionKey, Question, QuestionTranslation } from '../types';

export const SITE_ORIGIN = 'https://einbt.de';

/**
 * The exam's shape. Restated rather than imported from `lib/readiness.ts`, which
 * pulls in the whole deck and cannot load in `vite.config.ts`; the test asserts
 * the two agree.
 */
export const EXAM = { total: 33, federal: 30, state: 3, minutes: 60, passMark: 17 } as const;

/** Official BAMF sources, the same two the verification script checks against. */
export const BAMF_CATALOGUE_URL =
  'https://www.bamf.de/SharedDocs/Anlagen/DE/Integration/Einbuergerung/gesamtfragenkatalog-lebenindeutschland.pdf?__blob=publicationFile&v=23';
export const BAMF_TESTCENTER_URL = 'https://oet.bamf.de/ords/oetut/f?p=514:1::::::';

export const OG_IMAGE = { path: '/og-image.png', width: 1200, height: 630 } as const;

const OPTION_KEYS: readonly OptionKey[] = ['a', 'b', 'c', 'd'];

export interface StaticPage {
  /** Path inside `dist/`, e.g. `fragen/bayern/index.html`. */
  readonly fileName: string;
  /** Absolute URL path with a trailing slash, e.g. `/fragen/bayern/`. */
  readonly path: string;
  readonly html: string;
}

export interface StaticPageInput {
  readonly questions: readonly Question[];
  /** English translations by question id; a missing id shows the German only. */
  readonly english: Readonly<Record<string, QuestionTranslation>>;
  /** Date of the BAMF catalogue the data was verified against, e.g. `07.05.2025`, if known. */
  readonly catalogueStand: string | null;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** `Baden-Württemberg` -> `baden-wuerttemberg`: ASCII, the German way. */
export function stateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export const FEDERAL_PATH = '/fragen/';
export const ENGLISH_PATH = '/en/questions/';
export const statePath = (state: State): string => `${FEDERAL_PATH}${stateSlug(state.name)}/`;

/** Picture questions name their answer by number ("2"); say "Bild 2" as the catalogue does. */
function optionLabel(text: string, picture: string): string {
  return /^\d+$/.test(text.trim()) ? `${picture} ${text.trim()}` : text;
}

/**
 * JSON for a `<script type="application/ld+json">`. `<` is escaped so no string
 * in the data can close the script element.
 */
export function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

interface Crumb {
  readonly name: string;
  readonly path: string;
}

interface Alternate {
  readonly hreflang: string;
  readonly path: string;
}

interface Shell {
  readonly lang: 'de' | 'en';
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly crumbs: readonly Crumb[];
  readonly alternates: readonly Alternate[];
  readonly body: string;
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f4f6f8;--card:#fff;--fg:#0b1220;--muted:#5e687c;--line:#e4e7ec;--accent:#0f766e;--ok:#15803d}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#161b22;--fg:#e6edf3;--muted:#949eac;--line:#30363d;--accent:#2dd4bf;--ok:#4ade80}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:46rem;margin:0 auto;padding:1rem}
a{color:var(--accent)}
header{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.5rem 0}
header .brand{font-weight:700;text-decoration:none;color:var(--fg)}
.cta{display:inline-block;background:#0f766e;color:#fff;padding:.55rem 1rem;border-radius:.6rem;text-decoration:none;font-weight:600}
nav.crumbs{font-size:.9rem;color:var(--muted)}
nav.crumbs ol{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:.35rem}
nav.crumbs li+li::before{content:"\\203A";margin-right:.35rem}
h1{font-size:1.6rem;line-height:1.25;margin:.75rem 0}
.note{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:.75rem 1rem;font-size:.95rem}
.states{columns:2;padding-left:1.2rem}
.q{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:.75rem 1rem;margin:.75rem 0}
.q h3{font-size:.85rem;color:var(--muted);margin:0 0 .25rem;font-weight:600}
.q .stem{margin:0 0 .5rem;font-weight:600}
.q .tr{margin:-.25rem 0 .5rem;color:var(--muted)}
.q img{max-width:100%;height:auto;border-radius:.5rem}
.q ol{margin:.25rem 0 0;padding-left:1.6rem}
.q li.ok{color:var(--ok);font-weight:600}
.q .tag{font-size:.8rem;font-weight:600;white-space:nowrap}
.q li span[lang]{color:var(--muted);font-weight:400}
footer{margin:2rem 0 1rem;font-size:.9rem;color:var(--muted)}
`
  .trim()
  .replace(/\n/g, '');

const T = {
  de: {
    practise: 'Kostenlos üben',
    home: 'Startseite',
    crumbs: 'Brotkrumen-Navigation',
    disclaimer:
      'einbt.de ist eine private, unabhängige Lernhilfe und kein Angebot des Bundesamts für Migration und Flüchtlinge (BAMF) oder einer anderen Behörde.',
    legal: 'Impressum und Datenschutz',
  },
  en: {
    practise: 'Practise for free',
    home: 'Home',
    crumbs: 'Breadcrumb',
    disclaimer:
      'einbt.de is a private, independent study aid and not a service of the Federal Office for Migration and Refugees (BAMF) or any other authority.',
    legal: 'Legal notice and privacy (German)',
  },
} as const;

function page(shell: Shell): string {
  const t = T[shell.lang];
  const url = `${SITE_ORIGIN}${shell.path}`;
  const title = escapeHtml(shell.title);
  const description = escapeHtml(shell.description);
  const alternates = shell.alternates
    .map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="${SITE_ORIGIN}${a.path}">`)
    .join('');
  const crumbs = shell.crumbs
    .map((c, i) =>
      i === shell.crumbs.length - 1
        ? `<li aria-current="page">${escapeHtml(c.name)}</li>`
        : `<li><a href="${c.path}">${escapeHtml(c.name)}</a></li>`,
    )
    .join('');
  const structured = jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: shell.title,
        description: shell.description,
        inLanguage: shell.lang,
        isPartOf: { '@type': 'WebSite', name: 'einbt.de', url: `${SITE_ORIGIN}/` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: shell.crumbs.map((c, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: c.name,
          item: `${SITE_ORIGIN}${c.path}`,
        })),
      },
    ],
  });
  return `<!doctype html>
<html lang="${shell.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
${alternates}
<meta property="og:type" content="website">
<meta property="og:site_name" content="einbt.de">
<meta property="og:locale" content="${shell.lang === 'de' ? 'de_DE' : 'en_US'}">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${SITE_ORIGIN}${OG_IMAGE.path}">
<meta property="og:image:width" content="${OG_IMAGE.width}">
<meta property="og:image:height" content="${OG_IMAGE.height}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f4f6f8">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<style>${STYLE}</style>
${structured}
</head>
<body>
<div class="wrap">
<header><a class="brand" href="/">einbt.de</a><a class="cta" href="/">${t.practise}</a></header>
<nav class="crumbs" aria-label="${t.crumbs}"><ol>${crumbs}</ol></nav>
<main>
${shell.body}
</main>
<footer>
<p>${t.disclaimer}</p>
<p><a href="/legal">${t.legal}</a></p>
</footer>
</div>
</body>
</html>
`;
}

interface QuestionLabels {
  readonly heading: (q: Question) => string;
  readonly correct: string;
  readonly picture: string;
  readonly figure: (q: Question) => string;
}

const DE_LABELS: QuestionLabels = {
  heading: (q) => `Frage ${q.number}`,
  correct: 'richtige Antwort',
  picture: 'Bild',
  figure: (q) => `Abbildung zu Frage ${q.number}`,
};

/** One question, its four options in catalogue order, the right one marked in words. */
export function questionHtml(q: Question, labels: QuestionLabels, english?: QuestionTranslation): string {
  const id = q.scope === 'federal' ? `frage-${q.number}` : `landesfrage-${q.number}`;
  const options = OPTION_KEYS.map((key) => {
    const de = escapeHtml(optionLabel(q.options[key], labels.picture));
    const en = english ? ` <span lang="en">/ ${escapeHtml(optionLabel(english.options[key], 'Image'))}</span>` : '';
    return key === q.solution
      ? `<li class="ok"><strong>${de}</strong>${en} <span class="tag">(${labels.correct})</span></li>`
      : `<li>${de}${en}</li>`;
  }).join('');
  const image = q.image
    ? `<img src="/${escapeHtml(q.image)}" alt="${escapeHtml(labels.figure(q))}" loading="lazy" decoding="async">`
    : '';
  const translation = english ? `<p class="tr" lang="en">${escapeHtml(english.question)}</p>` : '';
  return `<section class="q" id="${id}"><h3>${escapeHtml(labels.heading(q))}</h3><p class="stem" lang="de">${escapeHtml(q.question)}</p>${translation}${image}<ol type="a">${options}</ol></section>`;
}

function federal(questions: readonly Question[]): Question[] {
  return questions.filter((q) => q.scope === 'federal').sort((a, b) => a.number - b.number);
}

function ofState(questions: readonly Question[], code: StateCode): Question[] {
  return questions.filter((q) => q.scope === 'state' && q.state === code).sort((a, b) => a.number - b.number);
}

function stateLinks(current: StateCode | null): string {
  const items = STATES.map((s) =>
    s.code === current
      ? `<li aria-current="page">${escapeHtml(s.name)}</li>`
      : `<li><a href="${statePath(s)}">${escapeHtml(s.name)}</a></li>`,
  ).join('');
  return `<ul class="states">${items}</ul>`;
}

function standNote(stand: string | null): string {
  return stand === null ? '' : ` (Stand ${escapeHtml(stand)})`;
}

function sourcesDe(stand: string | null): string {
  return `<p class="note">Die Fragen stammen aus dem <a href="${escapeHtml(BAMF_CATALOGUE_URL)}" rel="noopener">amtlichen Gesamtfragenkatalog des BAMF</a>${standNote(stand)}; die richtigen Antworten sind mit dem <a href="${escapeHtml(BAMF_TESTCENTER_URL)}" rel="noopener">Online-Testcenter des BAMF</a> abgeglichen. Verbindlich ist allein der amtliche Fragenkatalog.</p>`;
}

const APP_PITCH_DE = `<p>Auf <a href="/">einbt.de</a> können Sie kostenlos mit allen 310 Fragen Ihres Bundeslandes üben: Die App fragt Sie ab, wiederholt gezielt, was Sie noch nicht sicher wissen, und bietet Probeprüfungen im echten Format. Ohne Anmeldung, ohne Werbung, auch offline – und mit Übersetzungen der Fragen in sieben Sprachen.</p><p><a class="cta" href="/">Jetzt kostenlos üben</a></p>`;

function examFactsDe(): string {
  return `<p>Der Test besteht aus ${EXAM.total} Fragen mit je vier Antwortmöglichkeiten: ${EXAM.federal} aus den 300 allgemeinen Fragen und ${EXAM.state} aus den 10 Fragen zu Ihrem Bundesland. Sie haben ${EXAM.minutes} Minuten Zeit. Für die Einbürgerung brauchen Sie mindestens ${EXAM.passMark} richtige Antworten.</p>`;
}

export function federalPage(input: StaticPageInput): StaticPage {
  const qs = federal(input.questions);
  const body = `<h1>Einbürgerungstest: alle ${qs.length} Fragen mit Antworten</h1>
<p>Hier finden Sie alle ${qs.length} allgemeinen Fragen für den Einbürgerungstest und den Test „Leben in Deutschland“, jeweils mit der richtigen Antwort. Dazu kommen 10 Fragen zu Ihrem Bundesland – zusammen 310 Fragen, aus denen die Prüfung zusammengestellt wird.</p>
${examFactsDe()}
${APP_PITCH_DE}
${sourcesDe(input.catalogueStand)}
<h2>Fragen zu Ihrem Bundesland</h2>
${stateLinks(null)}
<p lang="en">English: <a href="${ENGLISH_PATH}" hreflang="en">all 300 questions with English translations</a>.</p>
<h2>Die ${qs.length} allgemeinen Fragen</h2>
${qs.map((q) => questionHtml(q, DE_LABELS)).join('\n')}`;
  return {
    fileName: 'fragen/index.html',
    path: FEDERAL_PATH,
    html: page({
      lang: 'de',
      path: FEDERAL_PATH,
      title: `Einbürgerungstest: alle ${qs.length} Fragen mit Antworten | einbt.de`,
      description: `Alle ${qs.length} Fragen des Einbürgerungstests („Leben in Deutschland“) mit richtigen Antworten, dazu die 10 Landesfragen je Bundesland. Kostenlos online üben auf einbt.de.`,
      crumbs: [
        { name: T.de.home, path: '/' },
        { name: 'Fragen', path: FEDERAL_PATH },
      ],
      alternates: [
        { hreflang: 'de', path: FEDERAL_PATH },
        { hreflang: 'en', path: ENGLISH_PATH },
        { hreflang: 'x-default', path: FEDERAL_PATH },
      ],
      body,
    }),
  };
}

export function statePage(input: StaticPageInput, state: State): StaticPage {
  const qs = ofState(input.questions, state.code);
  const path = statePath(state);
  const labels: QuestionLabels = { ...DE_LABELS, heading: (q) => `${state.name}, Frage ${q.number}` };
  const body = `<h1>Einbürgerungstest ${escapeHtml(state.name)}: die ${qs.length} Landesfragen mit Antworten</h1>
<p>Wer in ${escapeHtml(state.name)} wohnt, bekommt im Einbürgerungstest ${EXAM.state} der folgenden ${qs.length} Fragen zu ${escapeHtml(state.name)}. Die übrigen ${EXAM.federal} Fragen kommen aus den <a href="${FEDERAL_PATH}">300 allgemeinen Fragen</a>.</p>
${examFactsDe()}
${APP_PITCH_DE}
<h2>Die ${qs.length} Fragen zu ${escapeHtml(state.name)}</h2>
${qs.map((q) => questionHtml(q, labels)).join('\n')}
${sourcesDe(input.catalogueStand)}
<h2>Andere Bundesländer</h2>
${stateLinks(state.code)}`;
  return {
    fileName: `${path.slice(1)}index.html`,
    path,
    html: page({
      lang: 'de',
      path,
      title: `Einbürgerungstest ${state.name}: ${qs.length} Landesfragen mit Antworten`,
      description: `Die ${qs.length} Fragen zu ${state.name} im Einbürgerungstest („Leben in Deutschland“) mit richtigen Antworten. Dazu alle 300 allgemeinen Fragen – kostenlos online üben auf einbt.de.`,
      crumbs: [
        { name: T.de.home, path: '/' },
        { name: 'Fragen', path: FEDERAL_PATH },
        { name: state.name, path },
      ],
      alternates: [],
      body,
    }),
  };
}

export function englishPage(input: StaticPageInput): StaticPage {
  const qs = federal(input.questions);
  const labels: QuestionLabels = {
    heading: (q) => `Question ${q.number}`,
    correct: 'correct answer',
    picture: 'Bild',
    figure: (q) => `Picture for question ${q.number}`,
  };
  const body = `<h1>German citizenship test: all ${qs.length} questions with English translations</h1>
<p>These are all ${qs.length} general questions of the German naturalisation test (<span lang="de">Einbürgerungstest</span>, also called <span lang="de">„Leben in Deutschland“</span>), each with its correct answer and an English translation. Every candidate also gets questions about their federal state, from a list of 10 per state – <a href="${FEDERAL_PATH}" hreflang="de">see the state questions (German)</a>.</p>
<p>The test has ${EXAM.total} multiple-choice questions: ${EXAM.federal} from these ${qs.length} and ${EXAM.state} about your state. You have ${EXAM.minutes} minutes, and naturalisation needs at least ${EXAM.passMark} correct answers. The test itself is in German only; the translations here are a study aid, not official text.</p>
<p>On <a href="/">einbt.de</a> you can practise all 310 questions for your state for free – quizzes that repeat what you have not mastered yet, and mock exams in the real format. No account, no ads, works offline, with the interface in eight languages.</p>
<p><a class="cta" href="/">Start practising for free</a></p>
<p class="note">The questions come from the <a href="${escapeHtml(BAMF_CATALOGUE_URL)}" rel="noopener">official BAMF catalogue</a>${input.catalogueStand === null ? '' : ` (as of ${escapeHtml(input.catalogueStand)})`}; the correct answers are checked against the <a href="${escapeHtml(BAMF_TESTCENTER_URL)}" rel="noopener">BAMF online test centre</a>. Only the official catalogue is binding.</p>
<h2>The ${qs.length} general questions</h2>
${qs.map((q) => questionHtml(q, labels, input.english[q.id])).join('\n')}`;
  return {
    fileName: 'en/questions/index.html',
    path: ENGLISH_PATH,
    html: page({
      lang: 'en',
      path: ENGLISH_PATH,
      title: `German citizenship test: all ${qs.length} questions in English | einbt.de`,
      description: `All ${qs.length} questions of the German citizenship test (Einbürgerungstest, Leben in Deutschland) with correct answers and English translations. Practise for free on einbt.de.`,
      crumbs: [
        { name: T.en.home, path: '/' },
        { name: 'Questions in English', path: ENGLISH_PATH },
      ],
      alternates: [
        { hreflang: 'de', path: FEDERAL_PATH },
        { hreflang: 'en', path: ENGLISH_PATH },
        { hreflang: 'x-default', path: FEDERAL_PATH },
      ],
      body,
    }),
  };
}

export function buildStaticPages(input: StaticPageInput): StaticPage[] {
  return [federalPage(input), ...STATES.map((s) => statePage(input, s)), englishPage(input)];
}

/** Every indexable URL: the app's start page plus the static pages. */
export function sitemapXml(paths: readonly string[]): string {
  const urls = ['/', ...paths].map((p) => `  <url><loc>${escapeHtml(`${SITE_ORIGIN}${p}`)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** `Stand 07.05.2025` out of the verification report's source description, if it is there. */
export function catalogueStandFrom(sources: readonly string[]): string | null {
  for (const s of sources) {
    const m = /Stand (\d{2}\.\d{2}\.\d{4})/.exec(s);
    if (m?.[1]) return m[1];
  }
  return null;
}
