/**
 * official-answers.ts — the correct answers, from the BAMF itself.
 *
 * The official PDF catalogue has no answer key. The BAMF's Online-Testcenter
 * (oet.bamf.de, "Einbürgerungstest — Fragenkatalog zur Testvorbereitung") does:
 * every question page carries all four options as text and marks the correct
 * one in its HTML (`id="FARBE"`, labelled "richtige Antwort"), and the BAMF
 * says it keeps that catalogue current with political changes. The question
 * stem itself is served as an image there, which is why the stem text still
 * comes from the PDF; the two are numbered alike (Aufgabe 1–300 federal, then
 * 301–310 for the chosen Bundesland = the PDF's state Aufgabe 1–10).
 *
 * One request per question, sequential, with a pause between requests: 300
 * federal questions once, then the 10 of each of the 16 Bundesländer, about
 * 480 requests in all. Read-only: it never answers or submits a question.
 *
 *   tsx scripts/official-answers.ts <out.json> [--states BW,BY] [--federal 0..300] [--delay 700]
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const BASE = 'https://oet.bamf.de/ords/oetut/';
const START = `${BASE}f?p=514:1::::::`;
const UA = 'einbuergerungstest-catalogue-check (study app; weekly answer check)';

export const OET_STATES = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
} as const;
export type OetState = keyof typeof OET_STATES;

export interface OfficialAnswer {
  /** The official number: 1–300 federal; 1–10 within a Bundesland. */
  readonly aufgabe: number;
  /** The Testcenter's internal question id, stable across visits. */
  readonly oetId: string;
  /** The Testcenter's short code for the question, e.g. "ET5024a_Meinungsfreiheit". */
  readonly code: string;
  readonly options: readonly string[];
  /** Index into `options` of the correct one. */
  readonly correct: number;
  /** The id of the image the stem is drawn in; changes if the stem is redrawn. */
  readonly stemImage: string | null;
}

export interface OfficialAnswers {
  readonly source: string;
  readonly fetchedAt: string;
  readonly federal: readonly OfficialAnswer[];
  readonly states: Partial<Record<OetState, readonly OfficialAnswer[]>>;
}

/** A hash of what the answers say, not of when they were fetched. */
export function answersFingerprint(answers: OfficialAnswers): string {
  const { federal, states } = answers;
  const sorted = Object.fromEntries(Object.entries(states).sort(([a], [b]) => a.localeCompare(b)));
  return createHash('sha256')
    .update(JSON.stringify({ federal, states: sorted }))
    .digest('hex');
}

// ------------------------------------------------------------------ parsing

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const text = (s: string): string =>
  decode(s.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

export interface ParsedPage {
  readonly position: number;
  readonly total: number;
  readonly answer: Omit<OfficialAnswer, 'aufgabe'>;
  /** The goto list: position → internal id. */
  readonly ids: ReadonlyMap<number, string>;
}

/** One question page of the Testcenter. Throws on anything it does not recognise. */
export function parseQuestionPage(html: string): ParsedPage {
  const pos = /Aufgabe\s+(\d+)\s+von\s+(\d+)/.exec(html);
  if (pos === null) throw new Error('no "Aufgabe N von M" on the page');
  const rows = [...html.matchAll(/<tr>\s*<td headers="RICHTIGE_ANTWORT"([\s\S]*?)<\/tr>/g)].map((m) => m[1] ?? '');
  if (rows.length !== 4) throw new Error(`expected 4 options, found ${rows.length}`);
  const options = rows.map((row) => {
    const cell = /<td headers="ANTWORT"[^>]*>([\s\S]*?)<\/td>/.exec(row);
    if (cell === null) throw new Error('option row without an ANTWORT cell');
    return text(cell[1] ?? '');
  });
  const marked = rows.flatMap((row, i) => (/id="FARBE"/.test(row) && /richtige Antwort/.test(row) ? [i] : []));
  if (marked.length !== 1) throw new Error(`expected exactly 1 correct option, found ${marked.length}`);
  const oetId = /<input type="radio" name="f20" value="(\d+)"/.exec(rows[0] ?? '');
  const code = /id="P30_BESCHREIBUNG"[^>]*>([\s\S]*?)<\/span>/.exec(html);
  const stem = /show_pag_bild:::F514_PAG_THUMBNAIL,F514_PAG_BILD:,(\d+)/.exec(html);
  const select = /<select[^>]*name="P30_ROWNUM"[\s\S]*?<\/select>/.exec(html)?.[0] ?? '';
  const ids = new Map<number, string>();
  for (const m of select.matchAll(/<option value="(\d+)"[^>]*>(\d+)<\/option>/g)) ids.set(Number(m[2]), m[1] ?? '');
  // The goto list's id for this position is the question's own id.
  const own = ids.get(Number(pos[1]));
  return {
    position: Number(pos[1]),
    total: Number(pos[2]),
    answer: {
      oetId: own ?? oetId?.[1] ?? '',
      code: code ? text(code[1] ?? '') : '',
      options,
      correct: marked[0]!,
      stemImage: stem?.[1] ?? null,
    },
    ids,
  };
}

// ------------------------------------------------------------------ session

class Session {
  private cookies = new Map<string, string>();
  private page = '';
  constructor(private readonly delay: number) {}

  private async request(url: string, init: RequestInit = {}): Promise<string> {
    await new Promise((r) => setTimeout(r, this.delay));
    let target = url;
    let options: RequestInit = init;
    for (let hop = 0; hop < 6; hop += 1) {
      const res = await fetch(target, {
        ...options,
        redirect: 'manual',
        headers: {
          'User-Agent': UA,
          Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          ...options.headers,
        },
      });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const at = pair!.indexOf('=');
        this.cookies.set(pair!.slice(0, at).trim(), pair!.slice(at + 1).trim());
      }
      if (res.status >= 300 && res.status < 400) {
        target = new URL(res.headers.get('location') ?? '', target).toString();
        options = {};
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} from ${target}`);
      return res.text();
    }
    throw new Error(`too many redirects from ${url}`);
  }

  private field(name: string): string {
    // The hidden input carrying it, by name or id, with its value in either order.
    const tag = new RegExp(`<input[^>]*(?:name|id)="${name}"[^>]*>`).exec(this.page)?.[0];
    const value = tag === undefined ? null : /value="([^"]*)"/.exec(tag);
    if (value === null) throw new Error(`no ${name} on the page`);
    return decode(value[1] ?? '');
  }

  /** Submit the current page the way its own buttons do. */
  private async submit(step: string, request: string, items: readonly { n: string; v: string }[]): Promise<string> {
    const salt = this.field('pSalt');
    const body = new URLSearchParams({
      p_flow_id: '514',
      p_flow_step_id: step,
      p_instance: this.field('p_instance'),
      p_page_submission_id: this.field('p_page_submission_id'),
      p_request: request,
      p_reload_on_submit: 'A',
      p_json: JSON.stringify({
        pageItems: {
          itemsToSubmit: items,
          protected: this.field('pPageItemsProtected'),
          rowVersion: '',
          formRegionChecksums: [],
        },
        salt,
      }),
    });
    this.page = await this.request(`${BASE}wwv_flow.accept`, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return this.page;
  }

  /** A fresh visit with `state` chosen: lands on Aufgabe 1. */
  async start(state: OetState): Promise<ParsedPage> {
    this.cookies.clear();
    this.page = await this.request(START);
    const opt = new RegExp(`<option value="(\\d+)"[^>]*>${OET_STATES[state]}</option>`).exec(this.page);
    if (opt === null) throw new Error(`Bundesland ${OET_STATES[state]} is not offered`);
    return parseQuestionPage(await this.submit('1', 'SUBMIT', [{ n: 'P1_BUL_ID', v: opt[1] ?? '' }]));
  }

  async goto(id: string): Promise<ParsedPage> {
    return parseQuestionPage(await this.submit('30', 'P30_ROWNUM', [{ n: 'P30_ROWNUM', v: id }]));
  }
}

// ------------------------------------------------------------------ crawl

export async function fetchOfficialAnswers(opts: {
  readonly states?: readonly OetState[];
  readonly federal?: number;
  readonly delay?: number;
  readonly log?: (msg: string) => void;
}): Promise<OfficialAnswers> {
  const states = opts.states ?? (Object.keys(OET_STATES) as OetState[]);
  const federalCount = opts.federal ?? 300;
  const log = opts.log ?? (() => {});
  const session = new Session(opts.delay ?? 700);

  async function visit(page: ParsedPage, position: number): Promise<ParsedPage> {
    if (page.position === position) return page;
    const id = page.ids.get(position);
    if (id === undefined) throw new Error(`no Aufgabe ${position} in the goto list`);
    const next = await session.goto(id);
    if (next.position !== position) throw new Error(`asked for Aufgabe ${position}, got ${next.position}`);
    return next;
  }

  const federal: OfficialAnswer[] = [];
  const byState: Partial<Record<OetState, OfficialAnswer[]>> = {};
  for (const [si, state] of states.entries()) {
    let page = await session.start(state);
    if (page.total !== 310) throw new Error(`${state}: expected 310 questions, the Testcenter has ${page.total}`);
    if (si === 0) {
      for (let n = 1; n <= federalCount; n += 1) {
        page = await visit(page, n);
        federal.push({ aufgabe: n, ...page.answer });
        if (n % 50 === 0) log(`federal ${n}/${federalCount}`);
      }
    }
    const own: OfficialAnswer[] = [];
    for (let n = 301; n <= 310; n += 1) {
      page = await visit(page, n);
      own.push({ aufgabe: n - 300, ...page.answer });
    }
    byState[state] = own;
    log(`${state} done`);
  }
  return { source: START, fetchedAt: new Date().toISOString(), federal, states: byState };
}

// ------------------------------------------------------------------ CLI

const isMain = process.argv[1]?.endsWith('official-answers.ts');
if (isMain) {
  const args = process.argv.slice(2);
  const out = args.find((a) => !a.startsWith('--') && !/^\d|^[A-Z,]+$/.test(a));
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (out === undefined) {
    console.error('usage: tsx scripts/official-answers.ts <out.json> [--states BW,BY] [--federal N] [--delay ms]');
    process.exit(2);
  }
  const states = flag('--states')?.split(',') as OetState[] | undefined;
  const federal = flag('--federal');
  const delay = flag('--delay');
  const result = await fetchOfficialAnswers({
    ...(states ? { states } : {}),
    ...(federal ? { federal: Number(federal) } : {}),
    ...(delay ? { delay: Number(delay) } : {}),
    log: (m) => console.error(m),
  });
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  console.error(
    `wrote ${result.federal.length} federal + ${Object.values(result.states).flat().length} state answers to ${out}`,
  );
}
