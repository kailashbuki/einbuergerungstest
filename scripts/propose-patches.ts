/**
 * propose-patches.ts — turn what the BAMF changed into PATCHES entries.
 *
 * Run after `verify-questions.ts` has compared the dataset with the official
 * sources. Every finding where our text or answer differs from the BAMF's in
 * content (not formatting or doublet order) becomes one PATCHES entry in
 * `scripts/build-questions.ts`, appended at the end of the table:
 *
 *   - `match` is the text we ship now, so the entry applies to exactly that
 *     record and fails loudly if anything else changed it first;
 *   - `questionText` / `optionText` carry the official wording, `solution` the
 *     official answer, mapped onto our option letters by the verifier.
 *
 * It then lists, for the translation step, which fields of which questions
 * changed. It never touches progress data, translations or explanations.
 *
 *   tsx scripts/propose-patches.ts --out <dir>
 *     → edits scripts/build-questions.ts (only when there is something to patch)
 *     → <dir>/translate-request.json, <dir>/pr-body.md
 *     → prints `patches=<n>` for $GITHUB_OUTPUT
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = join(REPO, 'scripts/build-questions.ts');
const QUESTIONS = join(REPO, 'src/data/questions.json');
const REPORT = join(REPO, 'src/data/verification-report.json');

const LETTERS = ['a', 'b', 'c', 'd'] as const;
type Letter = (typeof LETTERS)[number];

/**
 * Where our wording differs from the catalogue on purpose (see README, "Three
 * places keep our wording"). Never proposed for replacement.
 */
export const KEEP_OURS: Readonly<Record<string, string>> = {
  'F179.a': 'the catalogue itself misspells "Niedersachsen"',
  'BB07.c': 'the catalogue’s bare "Brandenburg." is ambiguous with the state',
  'HE07.a': 'the catalogue’s bare "Frankfurt." is ambiguous with Frankfurt (Oder)',
};

interface Finding {
  readonly id: string;
  readonly severity: 'critical' | 'major' | 'minor';
  readonly kind: string;
  readonly ours: string;
  readonly official: string;
  readonly note: string;
}

interface OurQuestion {
  readonly id: string;
  readonly question: string;
  readonly options: Record<Letter, string>;
  readonly solution: Letter;
  readonly sourceId: string;
}

export interface Proposal {
  readonly id: string;
  readonly sourceId: string;
  readonly match: { readonly question: string; readonly options: Record<Letter, string> };
  questionText?: string;
  optionText?: Partial<Record<Letter, string>>;
  solution?: Letter;
  readonly notes: string[];
}

/** One proposal per question, from every finding that has an official replacement. */
export function proposalsFrom(
  findings: readonly Finding[],
  questions: readonly OurQuestion[],
): {
  proposals: Proposal[];
  skipped: { id: string; why: string }[];
} {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const proposals = new Map<string, Proposal>();
  const skipped: { id: string; why: string }[] = [];
  const proposalFor = (q: OurQuestion): Proposal => {
    let p = proposals.get(q.id);
    if (p === undefined) {
      p = { id: q.id, sourceId: q.sourceId, match: { question: q.question, options: { ...q.options } }, notes: [] };
      proposals.set(q.id, p);
    }
    return p;
  };

  for (const f of findings) {
    if (f.kind !== 'text' && f.kind !== 'solution') continue;
    if (KEEP_OURS[f.id] !== undefined) {
      skipped.push({ id: f.id, why: `kept on purpose: ${KEEP_OURS[f.id]}` });
      continue;
    }
    const [qid, letter] = f.id.split('.') as [string, Letter | undefined];
    const q = byId.get(qid);
    if (q === undefined) {
      skipped.push({ id: f.id, why: 'not one of our questions (a new official question: add it by hand)' });
      continue;
    }
    if (f.kind === 'solution') {
      // "b = Text" when the official answer was located among our options.
      const m = /^([abcd]) = /.exec(f.official);
      if (m === null) {
        skipped.push({ id: f.id, why: `no official answer to take: ${f.official}` });
        continue;
      }
      const p = proposalFor(q);
      p.solution = m[1] as Letter;
      p.notes.push(`answer ${q.solution} → ${f.official}`);
    } else if (letter === undefined) {
      const p = proposalFor(q);
      p.questionText = f.official;
      p.notes.push(`question reworded`);
    } else if (LETTERS.includes(letter)) {
      const p = proposalFor(q);
      p.optionText = { ...p.optionText, [letter]: f.official };
      p.notes.push(`option ${letter} reworded`);
    }
  }
  return { proposals: [...proposals.values()], skipped };
}

/** The TypeScript source of one PATCHES entry. */
export function renderPatch(p: Proposal, date: string): string {
  // Single-quoted, like the rest of the file.
  const s = (v: string) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const lines = [
    '  {',
    `    // FROM THE CATALOGUE WATCH (${date}): ${p.id}, ${p.notes.join('; ')}.`,
    '    // Official wording from the BAMF catalogue PDF, answer from the BAMF Online-Testcenter.',
    `    sourceId: ${s(p.sourceId)},`,
    '    match: {',
    `      question: ${s(p.match.question)},`,
    '      options: {',
    ...LETTERS.map((l) => `        ${l}: ${s(p.match.options[l])},`),
    '      },',
    '    },',
  ];
  if (p.questionText !== undefined) lines.push(`    questionText: ${s(p.questionText)},`);
  if (p.optionText !== undefined) {
    lines.push('    optionText: {');
    for (const l of LETTERS) if (p.optionText[l] !== undefined) lines.push(`      ${l}: ${s(p.optionText[l]!)},`);
    lines.push('    },');
  }
  if (p.solution !== undefined) lines.push(`    solution: '${p.solution}',`);
  lines.push(`    reason: ${s(`official BAMF catalogue (${date}): ${p.notes.join('; ')}`)},`, '  },');
  return lines.join('\n');
}

/** `source` with `entries` appended at the end of the PATCHES table. */
export function insertPatches(source: string, entries: readonly string[]): string {
  const start = source.indexOf('const PATCHES: readonly Patch[] = [');
  if (start < 0) throw new Error('PATCHES table not found in build-questions.ts');
  const end = source.indexOf('\n];\n', start);
  if (end < 0) throw new Error('end of the PATCHES table not found');
  return `${source.slice(0, end)}\n${entries.join('\n')}${source.slice(end)}`;
}

function main(): void {
  const args = process.argv.slice(2);
  const out = args[args.indexOf('--out') + 1];
  if (!args.includes('--out') || out === undefined) {
    console.error('usage: tsx scripts/propose-patches.ts --out <dir>');
    process.exit(2);
  }
  const report = JSON.parse(readFileSync(REPORT, 'utf8')) as { findings: Finding[] };
  const questions = JSON.parse(readFileSync(QUESTIONS, 'utf8')) as OurQuestion[];
  const { proposals, skipped } = proposalsFrom(report.findings, questions);
  const date = new Date().toISOString().slice(0, 10);

  mkdirSync(out, { recursive: true });
  if (proposals.length > 0) {
    writeFileSync(
      BUILD,
      insertPatches(
        readFileSync(BUILD, 'utf8'),
        proposals.map((p) => renderPatch(p, date)),
      ),
    );
  }
  // What the translation step must redo: only the fields that changed.
  const request = proposals.map((p) => ({
    id: p.id,
    question: p.questionText !== undefined,
    options: Object.keys(p.optionText ?? {}),
    answerChanged: p.solution !== undefined,
  }));
  writeFileSync(join(out, 'translate-request.json'), `${JSON.stringify(request, null, 2)}\n`);

  const body = [
    'Proposed by the weekly catalogue watch from the BAMF’s own sources: wording from the official PDF, answers from the Online-Testcenter (oet.bamf.de). **Draft: review every entry before merging.**',
    '',
    '## PATCHES added to `scripts/build-questions.ts`',
    '',
    ...(proposals.length > 0 ? proposals.map((p) => `- **${p.id}**: ${p.notes.join('; ')}`) : ['(none)']),
    '',
    ...(skipped.length > 0 ? ['## Not patched', '', ...skipped.map((s) => `- ${s.id}: ${s.why}`), ''] : []),
    '## Before merging',
    '',
    '- [ ] Each change matches oet.bamf.de and the PDF.',
    '- [ ] The translations read well and keep exactly one option right (machine-drafted by Gemini; see the translation note below).',
    '- [ ] Where an answer changed, the explanation (German and translations) still fits; explanations are not rewritten automatically.',
    '- [ ] Progress is stored per question id and is not touched: a changed question keeps its history.',
    '',
  ].join('\n');
  writeFileSync(join(out, 'pr-body.md'), body);
  console.log(`patches=${proposals.length}`);
  console.error(`${proposals.length} patch(es), ${skipped.length} skipped`);
}

if (process.argv[1]?.endsWith('propose-patches.ts')) main();
