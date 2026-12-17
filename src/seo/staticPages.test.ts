import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import questions from '@/data/questions.json';
import english from '@/data/i18n/questions.en.json';
import report from '@/data/verification-report.json';
import { STATES } from '@/data/states';
import { FEDERAL_WEIGHT, OUT_OF, PASS_MARK, STATE_WEIGHT } from '@/lib/readiness';
import { MOCK_DURATION_MS } from '@/lib/mockExam';
import type { Question, QuestionTranslation } from '@/types';
import {
  buildStaticPages,
  catalogueStandFrom,
  EXAM,
  escapeHtml,
  jsonLd,
  questionHtml,
  sitemapXml,
  stateSlug,
  type StaticPageInput,
} from './staticPages';

const INPUT: StaticPageInput = {
  questions: questions as Question[],
  english: english as Record<string, QuestionTranslation>,
  catalogueStand: catalogueStandFrom(report.method.sources),
};
const PAGES = buildStaticPages(INPUT);
const byPath = (path: string) => {
  const p = PAGES.find((x) => x.path === path);
  if (!p) throw new Error(`no page at ${path}`);
  return p;
};
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('the static SEO pages', () => {
  it('states the exam the way the app scores it', () => {
    expect(EXAM).toEqual({
      total: OUT_OF,
      federal: FEDERAL_WEIGHT,
      state: STATE_WEIGHT,
      minutes: MOCK_DURATION_MS / 60_000,
      passMark: PASS_MARK,
    });
  });

  it('emits one federal page, one page per Bundesland and one English page, each as an index.html', () => {
    expect(PAGES).toHaveLength(1 + STATES.length + 1);
    expect(new Set(PAGES.map((p) => p.path)).size).toBe(PAGES.length);
    for (const p of PAGES) {
      expect(p.path).toMatch(/^\/[a-z0-9/-]+\/$/);
      // A real file at <path>index.html is what makes GitHub Pages answer 200.
      expect(p.fileName).toBe(`${p.path.slice(1)}index.html`);
    }
    expect(byPath('/fragen/baden-wuerttemberg/').fileName).toBe('fragen/baden-wuerttemberg/index.html');
  });

  it('lists all 300 federal questions, each with exactly one answer marked correct, and it is the right one', () => {
    const doc = parse(byPath('/fragen/').html);
    const sections = [...doc.querySelectorAll('section.q')];
    expect(sections).toHaveLength(300);
    for (const section of sections) {
      const number = Number(section.id.replace('frage-', ''));
      const q = (questions as Question[]).find((x) => x.scope === 'federal' && x.number === number);
      expect(q, section.id).toBeDefined();
      const items = [...section.querySelectorAll('ol > li')];
      expect(items).toHaveLength(4);
      const correct = items.filter((li) => li.classList.contains('ok'));
      expect(correct).toHaveLength(1);
      expect(items.indexOf(correct[0]!)).toBe(['a', 'b', 'c', 'd'].indexOf(q!.solution));
      expect(correct[0]!.textContent).toContain('richtige Antwort');
    }
  });

  it('gives each Bundesland its own 10 questions and no one else’s', () => {
    for (const state of STATES) {
      const doc = parse(byPath(`/fragen/${stateSlug(state.name)}/`).html);
      expect(doc.querySelector('h1')!.textContent).toContain(state.name);
      const stems = [...doc.querySelectorAll('section.q .stem')].map((el) => el.textContent);
      const own = (questions as Question[]).filter((q) => q.state === state.code).map((q) => q.question);
      expect(stems).toEqual(own);
      expect(stems).toHaveLength(10);
    }
  });

  it('shows the English translation under the German original on the English page', () => {
    const doc = parse(byPath('/en/questions/').html);
    expect(doc.documentElement.lang).toBe('en');
    const first = doc.getElementById('frage-1')!;
    expect(first.querySelector('.stem')!.textContent).toBe('Was war am 8. Mai 1945?');
    expect(first.querySelector('.tr')!.textContent).toBe(INPUT.english['F001']!.question);
    expect(first.querySelector('li.ok')!.textContent).toContain('correct answer');
  });

  it('carries the head tags a search result needs, on every page', () => {
    for (const p of PAGES) {
      const doc = parse(p.html);
      expect(doc.title.length, p.path).toBeGreaterThan(20);
      expect(doc.title.length, p.path).toBeLessThanOrEqual(75);
      const description = doc.querySelector('meta[name="description"]')!.getAttribute('content')!;
      expect(description.length, p.path).toBeGreaterThan(80);
      expect(description.length, p.path).toBeLessThanOrEqual(200);
      expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe(`https://einbt.de${p.path}`);
      expect(doc.querySelectorAll('h1')).toHaveLength(1);
      expect(doc.querySelector('meta[property="og:image"]')!.getAttribute('content')).toBe(
        'https://einbt.de/og-image.png',
      );
      // Honesty: every page says it is not the BAMF, and links the Impressum.
      expect(doc.querySelector('footer')!.textContent).toMatch(
        /kein Angebot des Bundesamts|not a service of the Federal/,
      );
      expect(doc.querySelector('footer a[href="/legal"]')).not.toBeNull();
      // And leads into the app.
      expect(doc.querySelector('a.cta[href="/"]')).not.toBeNull();
    }
    expect(parse(byPath('/fragen/').html).documentElement.lang).toBe('de');
  });

  it('pairs hreflang only between the two pages that really are translations of each other', () => {
    const hreflangs = (path: string) =>
      [...parse(byPath(path).html).querySelectorAll('link[rel="alternate"][hreflang]')].map(
        (l) => `${l.getAttribute('hreflang')} ${l.getAttribute('href')}`,
      );
    const pair = [
      'de https://einbt.de/fragen/',
      'en https://einbt.de/en/questions/',
      'x-default https://einbt.de/fragen/',
    ];
    expect(hreflangs('/fragen/')).toEqual(pair);
    expect(hreflangs('/en/questions/')).toEqual(pair);
    expect(hreflangs('/fragen/bayern/')).toEqual([]);
  });

  it('emits valid JSON-LD whose breadcrumbs match the visible ones', () => {
    for (const p of PAGES) {
      const doc = parse(p.html);
      const data = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
      const crumbs = data['@graph'].find((n: { '@type': string }) => n['@type'] === 'BreadcrumbList');
      const visible = [...doc.querySelectorAll('nav.crumbs li')].map((li) => li.textContent);
      expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual(visible);
      expect(crumbs.itemListElement.at(-1).item).toBe(`https://einbt.de${p.path}`);
    }
  });

  it('names the catalogue date from the verification report', () => {
    expect(INPUT.catalogueStand).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(byPath('/fragen/').html).toContain(`Stand ${INPUT.catalogueStand}`);
    expect(catalogueStandFrom(['no date here'])).toBeNull();
  });
});

describe('questionHtml', () => {
  const base: Question = {
    id: 'F999',
    number: 999,
    scope: 'federal',
    question: 'Ist <b>"Tom & Jerry"</b> erlaubt?',
    options: { a: 'ja', b: 'nein', c: '3', d: "l'un" },
    solution: 'b',
    category: 'general',
    explanation: '',
    sourceId: 'x',
  };
  const labels = { heading: () => 'Frage 999', correct: 'richtige Antwort', picture: 'Bild', figure: () => 'Bild' };

  it('escapes catalogue text instead of injecting it as markup', () => {
    const html = questionHtml(base, labels);
    expect(html).toContain('Ist &lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt; erlaubt?');
    expect(html).toContain('l&#39;un');
    expect(parse(html).querySelector('b')).toBeNull();
  });

  it('names a bare picture number as the catalogue does', () => {
    expect(questionHtml(base, labels)).toContain('<li>Bild 3</li>');
  });

  it('shows the picture for a picture question', () => {
    const img = parse(questionHtml({ ...base, image: 'img/f043.jpg' }, labels)).querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/img/f043.jpg');
    expect(img.getAttribute('alt')).toBe('Bild');
  });
});

describe('helpers', () => {
  it('slugs every Bundesland to plain ASCII, uniquely', () => {
    const slugs = STATES.map((s) => stateSlug(s.name));
    expect(new Set(slugs).size).toBe(16);
    for (const s of slugs) expect(s).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(stateSlug('Thüringen')).toBe('thueringen');
    expect(stateSlug('Baden-Württemberg')).toBe('baden-wuerttemberg');
  });

  it('escapes all five HTML-special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  it('writes JSON-LD that no string in it can break out of', () => {
    const html = jsonLd({ name: '</script><script>alert(1)</script>' });
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    const script = parse(`<head>${html}</head>`).querySelector('script')!;
    expect(JSON.parse(script.textContent!)).toEqual({ name: '</script><script>alert(1)</script>' });
  });

  it('builds a sitemap of the start page plus every static page', () => {
    const xml = sitemapXml(PAGES.map((p) => p.path));
    const locs = [...new DOMParser().parseFromString(xml, 'application/xml').querySelectorAll('loc')].map(
      (l) => l.textContent,
    );
    expect(locs).toEqual(['https://einbt.de/', ...PAGES.map((p) => `https://einbt.de${p.path}`)]);
  });
});

describe('the site wiring', () => {
  const CONFIG = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  const ROBOTS = readFileSync(resolve(process.cwd(), 'public/robots.txt'), 'utf8');

  it('keeps the static pages out of the precache and out of the app-shell fallback', () => {
    expect(CONFIG).toContain("const SEO_PAGE_GLOBS = ['fragen/**', 'en/**', 'og-image.png'];");
    expect(CONFIG).toContain('globIgnores: [...DEFERRED_GLOB_IGNORES, ...SEO_PAGE_GLOBS]');
    expect(CONFIG).toContain('navigateFallbackDenylist: SEO_PAGE_PATHS');
    // The same literal as in the config, so the two cannot drift apart.
    expect(CONFIG).toContain(
      'const SEO_PAGE_PATHS = [/^\\/fragen(\\/|$)/, /^\\/en\\/questions(\\/|$)/, /^\\/sitemap\\.xml$/];',
    );
    const deny = [/^\/fragen(\/|$)/, /^\/en\/questions(\/|$)/, /^\/sitemap\.xml$/];
    for (const p of PAGES)
      expect(
        deny.some((r) => r.test(p.path)),
        p.path,
      ).toBe(true);
    // The app's own routes must still get the app shell.
    for (const route of ['/', '/worlds', '/mock', '/settings', '/legal', '/onboarding', '/fragenkatalog']) {
      expect(
        deny.some((r) => r.test(route)),
        route,
      ).toBe(false);
    }
  });

  it('gives the app shell a German title, description, canonical and valid JSON-LD', () => {
    const doc = parse(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'));
    expect(doc.documentElement.lang).toBe('de');
    expect(doc.title).toContain('Einbürgerungstest');
    expect(doc.querySelector('meta[name="description"]')!.getAttribute('content')).toContain('Einbürgerungstest');
    expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe('https://einbt.de/');
    const data = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(data['@graph'].map((n: { '@type': string }) => n['@type'])).toEqual(['WebSite', 'WebApplication']);
    // No made-up ratings or reviews: only what the page can show to be true.
    expect(JSON.stringify(data)).not.toMatch(/aggregateRating|review/i);
    // The share image every page names really ships.
    const png = readFileSync(resolve(process.cwd(), 'public/og-image.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('points crawlers at the sitemap', () => {
    expect(ROBOTS).toMatch(/^Sitemap: https:\/\/einbt\.de\/sitemap\.xml$/m);
  });
});
