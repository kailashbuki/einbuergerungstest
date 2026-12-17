/**
 * translate-changes.mjs — draft the translations of questions the BAMF changed.
 *
 * Reads the list `propose-patches.ts` wrote (which fields of which questions
 * changed), the new German text from src/data/questions.json, and the current
 * translations in src/data/i18n/, and asks Gemini for the changed fields only,
 * in all seven languages at once. The current translations go along as context
 * so terminology stays as it was. Unchanged fields, and every explanation, are
 * left exactly as they are.
 *
 * Plain Node with no dependencies, on purpose: the job that runs it holds the
 * API key and installs no packages. Only public catalogue text is sent.
 *
 *   GEMINI_API_KEY=... node scripts/translate-changes.mjs <translate-request.json> <report.md>
 *   optional: GEMINI_MODEL (default gemini-2.5-flash), GEMINI_API_BASE, TRANSLATE_DELAY_MS
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = { en: 'English', fr: 'French', tr: 'Turkish', ru: 'Russian', uk: 'Ukrainian', hi: 'Hindi', ar: 'Arabic' };
const LETTERS = ['a', 'b', 'c', 'd'];
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const BASE = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const DELAY = Number(process.env.TRANSLATE_DELAY_MS ?? 7000); // the free tier allows a few requests a minute

/** Same layout as build-questions.ts writes: sorted keys, two spaces, trailing newline. */
function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v !== null && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortDeep(v[k])]),
    );
  }
  return v;
}
const stable = (v) => `${JSON.stringify(sortDeep(v), null, 2)}\n`;

/** The response shape Gemini must return: one object per language with just the changed fields. */
export function schemaFor(item) {
  const fields = {};
  if (item.question) fields.question = { type: 'STRING' };
  if (item.options.length > 0) {
    fields.options = {
      type: 'OBJECT',
      properties: Object.fromEntries(item.options.map((l) => [l, { type: 'STRING' }])),
      required: item.options,
    };
  }
  const perLang = { type: 'OBJECT', properties: fields, required: Object.keys(fields) };
  return {
    type: 'OBJECT',
    properties: Object.fromEntries(Object.keys(LANGS).map((l) => [l, perLang])),
    required: Object.keys(LANGS),
  };
}

export function promptFor(item, german, current) {
  const changed = [item.question ? 'the question' : null, ...item.options.map((l) => `option ${l}`)].filter(Boolean);
  return [
    'You translate questions of the official German citizenship test ("Einbürgerungstest", BAMF) for a study app.',
    `The BAMF changed ${changed.join(' and ')} of this question. Translate only the changed parts from German into each language.`,
    'Rules: translate faithfully, no explanations or hints; keep the meaning precise enough that exactly the same option is right as in German;',
    'keep German proper names, institutions and laws as the existing translations render them; keep each option short like the German; match the punctuation style of the existing translation.',
    '',
    `German (new): ${JSON.stringify({ question: german.question, options: german.options })}`,
    '',
    'Existing translations, for terminology and style (the changed parts in them are outdated):',
    JSON.stringify(
      Object.fromEntries(
        Object.keys(LANGS).map((l) => [l, { question: current[l]?.question, options: current[l]?.options }]),
      ),
    ),
  ].join('\n');
}

/** Problems with one language's answer, or [] when it can be used. */
export function problemsWith(item, out, current) {
  const problems = [];
  if (item.question && !(typeof out?.question === 'string' && out.question.trim())) problems.push('empty question');
  for (const l of item.options)
    if (!(typeof out?.options?.[l] === 'string' && out.options[l].trim())) problems.push(`empty option ${l}`);
  const merged = LETTERS.map((l) => (item.options.includes(l) ? out?.options?.[l] : current?.options?.[l])?.trim());
  if (new Set(merged).size !== 4) problems.push('two options would read the same');
  return problems;
}

async function gemini(prompt, schema) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(`${BASE}/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2 },
      }),
    });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 15000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return JSON.parse(text);
  }
  throw new Error('Gemini kept refusing (rate limit or server error)');
}

async function main() {
  const [requestPath, reportPath] = process.argv.slice(2);
  if (!requestPath || !reportPath) {
    console.error('usage: node scripts/translate-changes.mjs <translate-request.json> <report.md>');
    process.exit(2);
  }
  const request = JSON.parse(readFileSync(requestPath, 'utf8')).filter((i) => i.question || i.options.length > 0);
  const report = ['## Translations', ''];
  if (request.length === 0) {
    report.push('Only answers changed; no question or option text to translate.');
  } else if (!process.env.GEMINI_API_KEY) {
    report.push(
      '⚠️ No `GEMINI_API_KEY` secret is set, so nothing was translated. These still show the old translation:',
      '',
    );
    for (const i of request) report.push(`- ${i.id}`);
  } else {
    const questions = new Map(
      JSON.parse(readFileSync(join(REPO, 'src/data/questions.json'), 'utf8')).map((q) => [q.id, q]),
    );
    const bundlePath = (l) => join(REPO, `src/data/i18n/questions.${l}.json`);
    const bundles = Object.fromEntries(
      Object.keys(LANGS).map((l) => [l, JSON.parse(readFileSync(bundlePath(l), 'utf8'))]),
    );
    report.push(
      `Machine-drafted with ${MODEL}; only the changed fields were replaced. Please have them read by someone who speaks each language.`,
      '',
    );
    for (const [n, item] of request.entries()) {
      if (n > 0) await new Promise((r) => setTimeout(r, DELAY));
      const german = questions.get(item.id);
      const current = Object.fromEntries(Object.keys(LANGS).map((l) => [l, bundles[l][item.id]]));
      try {
        const out = await gemini(promptFor(item, german, current), schemaFor(item));
        const done = [];
        for (const l of Object.keys(LANGS)) {
          const problems = problemsWith(item, out[l], current[l]);
          if (problems.length > 0 || current[l] === undefined) {
            report.push(`- ⚠️ ${item.id} ${l}: not replaced (${problems.join(', ') || 'no existing entry'})`);
            continue;
          }
          const entry = { ...current[l], options: { ...current[l].options } };
          if (item.question) entry.question = out[l].question.trim();
          for (const letter of item.options) entry.options[letter] = out[l].options[letter].trim();
          bundles[l][item.id] = entry;
          done.push(l);
        }
        report.push(`- ${item.id}: ${done.length === 7 ? 'all 7 languages' : done.join(', ') || 'none'}`);
      } catch (error) {
        report.push(`- ⚠️ ${item.id}: not translated (${error.message})`);
      }
    }
    for (const l of Object.keys(LANGS)) writeFileSync(bundlePath(l), stable(bundles[l]));
  }
  writeFileSync(reportPath, `${report.join('\n')}\n`);
  console.error(report.join('\n'));
}

if (process.argv[1]?.endsWith('translate-changes.mjs')) await main();
