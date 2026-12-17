/**
 * watch-catalogue.ts — has the BAMF changed the questions or the answers?
 *
 * Run after `verify-questions.ts --refresh`, which fetches both official
 * sources (the PDF catalogue and the Online-Testcenter's answers) and rewrites
 * `src/data/verification-report.json`. This compares that fresh run with what
 * is committed:
 *
 *   - the committed answer snapshot, `scripts/data/official-answers.json`, per
 *     Aufgabe: a changed correct answer, changed options, a redrawn question
 *     (its stem image changed), questions added or removed;
 *   - the PDF's fingerprint;
 *   - the verifier's findings: any answer in OUR dataset that no longer matches
 *     the official one is critical.
 *
 * It never edits the dataset. Its output is a verdict and an issue body:
 *
 *   tsx scripts/watch-catalogue.ts --baseline <committed report> --out <dir>
 *     → <dir>/result.json  { changed: boolean, critical: boolean, title }
 *     → <dir>/issue.md     (only when changed)
 *     → prints `changed=true|false` and `title=...` for $GITHUB_OUTPUT
 *
 * After a reviewed update: copy the fresh answers over the snapshot
 * (`--accept` does that) and commit it with the regenerated report.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OfficialAnswer, OfficialAnswers } from './official-answers';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT = join(REPO, 'src/data/verification-report.json');
const SNAPSHOT = join(REPO, 'scripts/data/official-answers.json');
const FRESH = '/tmp/eb-cache/official-answers.json';

interface Finding {
  readonly id: string;
  readonly severity: 'critical' | 'major' | 'minor';
  readonly kind: string;
  readonly ours: string;
  readonly official: string;
  readonly note: string;
}

interface Report {
  readonly summary: Record<string, number>;
  readonly extraction: { readonly fingerprints?: { readonly pdfSha256: string; readonly answersSha256: string } };
  readonly findings: readonly Finding[];
}

export interface Change {
  readonly where: string;
  readonly what: string;
}

const label = (scope: string, a: { aufgabe: number }) =>
  scope === 'F' ? `Aufgabe ${a.aufgabe}` : `${scope} Aufgabe ${a.aufgabe}`;
const quote = (s: string | undefined) => `“${s ?? '?'}”`;

/** Every difference between two answer sets, Aufgabe by Aufgabe. */
export function diffAnswers(before: OfficialAnswers, after: OfficialAnswers): Change[] {
  const changes: Change[] = [];
  const scopes: [string, readonly OfficialAnswer[], readonly OfficialAnswer[]][] = [
    ['F', before.federal, after.federal],
    ...[...new Set([...Object.keys(before.states), ...Object.keys(after.states)])]
      .sort()
      .map((s): [string, readonly OfficialAnswer[], readonly OfficialAnswer[]] => [
        s,
        before.states[s as keyof typeof before.states] ?? [],
        after.states[s as keyof typeof after.states] ?? [],
      ]),
  ];
  for (const [scope, old, now] of scopes) {
    const byNumber = new Map(old.map((a) => [a.aufgabe, a]));
    const seen = new Set<number>();
    for (const a of now) {
      seen.add(a.aufgabe);
      const b = byNumber.get(a.aufgabe);
      const where = label(scope, a);
      if (b === undefined) {
        changes.push({ where, what: `new question (${a.code}), answer ${quote(a.options[a.correct])}` });
        continue;
      }
      if (b.oetId !== a.oetId || b.code !== a.code) {
        changes.push({ where, what: `a different question now: ${b.code} → ${a.code}` });
        continue;
      }
      if (b.options.join('\u0000') !== a.options.join('\u0000')) {
        const changed = a.options.flatMap((o, i) =>
          o !== b.options[i] ? [`${quote(b.options[i])} → ${quote(o)}`] : [],
        );
        changes.push({ where, what: `options reworded or reordered: ${changed.join('; ')}` });
      }
      // A different option is right now (not the same one reworded or moved).
      if (b.correct !== a.correct && b.options[b.correct] !== a.options[a.correct]) {
        changes.push({
          where,
          what: `**correct answer changed**: ${quote(b.options[b.correct])} → ${quote(a.options[a.correct])}`,
        });
      }
      if (b.stemImage !== a.stemImage)
        changes.push({ where, what: 'question redrawn (its image changed): check the wording in the PDF' });
    }
    for (const b of old)
      if (!seen.has(b.aufgabe)) changes.push({ where: label(scope, b), what: `removed (${b.code})` });
  }
  return changes;
}

const findingKey = (f: Finding) => `${f.id}|${f.kind}|${f.ours}|${f.official}`;

/** Findings in the fresh report that the committed one did not have. */
export function newFindings(before: Report, after: Report): Finding[] {
  const known = new Set(before.findings.map(findingKey));
  return after.findings.filter((f) => !known.has(findingKey(f)));
}

export function issueBody(o: {
  readonly answerChanges: readonly Change[];
  readonly findings: readonly Finding[];
  readonly pdfChanged: boolean;
  readonly before: Report;
  readonly after: Report;
}): string {
  const lines = [
    'The weekly check against the BAMF’s own sources found a change. Nothing was edited: review it, then update the dataset.',
    '',
  ];
  const critical = o.findings.filter((f) => f.severity === 'critical');
  if (critical.length > 0) {
    lines.push('## ⚠️ Our answers that no longer match the official ones', '');
    for (const f of critical)
      lines.push(`- **${f.id}** (${f.kind}): ours ${quote(f.ours)}, official ${quote(f.official)}. ${f.note}`);
    lines.push('');
  }
  if (o.answerChanges.length > 0) {
    lines.push('## Changes in the Online-Testcenter (oet.bamf.de)', '');
    for (const c of o.answerChanges) lines.push(`- ${c.where}: ${c.what}`);
    lines.push('');
  }
  if (o.pdfChanged)
    lines.push(
      '## The PDF catalogue changed',
      '',
      'Its file is different from the one last verified. Any wording change is listed under “Other new findings”.',
      '',
    );
  const other = o.findings.filter((f) => f.severity !== 'critical');
  if (other.length > 0) {
    lines.push('## Other new findings', '');
    for (const f of other)
      lines.push(
        `- ${f.severity} · **${f.id}** (${f.kind}): ours ${quote(f.ours)}, official ${quote(f.official)}. ${f.note}`,
      );
    lines.push('');
  }
  const summary = Object.keys(o.after.summary)
    .map((k) => `| ${k} | ${o.before.summary[k] ?? '–'} | ${o.after.summary[k]} |`)
    .join('\n');
  lines.push('## Verifier summary', '', '| | committed | now |', '|---|---|---|', summary, '');
  lines.push(
    '## Next steps',
    '',
    '1. Check each change against https://oet.bamf.de/ords/oetut/f?p=514 and the PDF.',
    '2. Fix `scripts/build-questions.ts` (its `PATCHES`), rebuild, and re-run `npm run verify:questions -- --refresh` until it has no critical finding.',
    '3. Translations: a reworded question needs its 7 translations reviewed too.',
    '4. Progress is kept per question id: never delete a record; a reworded question keeps its history.',
    '5. Accept the new official state with `npx tsx scripts/watch-catalogue.ts --accept` and commit the snapshot and report.',
  );
  return `${lines.join('\n')}\n`;
}

function main(): void {
  const args = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args.includes('--accept')) {
    mkdirSync(dirname(SNAPSHOT), { recursive: true });
    copyFileSync(FRESH, SNAPSHOT);
    console.error(`accepted: ${FRESH} → ${SNAPSHOT}`);
    return;
  }
  const baselinePath = flag('--baseline');
  const out = flag('--out');
  if (baselinePath === undefined || out === undefined) {
    console.error('usage: tsx scripts/watch-catalogue.ts --baseline <committed report> --out <dir>   |   --accept');
    process.exit(2);
  }
  if (!existsSync(FRESH)) throw new Error(`no fresh answers at ${FRESH}: run verify-questions.ts --refresh first`);
  const before = JSON.parse(readFileSync(baselinePath, 'utf8')) as Report;
  const after = JSON.parse(readFileSync(REPORT, 'utf8')) as Report;
  const answerChanges = diffAnswers(
    JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as OfficialAnswers,
    JSON.parse(readFileSync(FRESH, 'utf8')) as OfficialAnswers,
  );
  const findings = newFindings(before, after);
  const pdfBefore = before.extraction.fingerprints?.pdfSha256;
  const pdfChanged = pdfBefore !== undefined && pdfBefore !== after.extraction.fingerprints?.pdfSha256;
  const critical = after.findings.some((f) => f.severity === 'critical');
  const changed = answerChanges.length > 0 || findings.length > 0 || pdfChanged || critical;
  const title = critical
    ? 'Official catalogue: our answers no longer match the BAMF’s'
    : 'Official catalogue changed: review needed';

  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'result.json'),
    `${JSON.stringify({ changed, critical, title, answerChanges: answerChanges.length, newFindings: findings.length, pdfChanged }, null, 2)}\n`,
  );
  if (changed) writeFileSync(join(out, 'issue.md'), issueBody({ answerChanges, findings, pdfChanged, before, after }));
  console.log(`changed=${changed}`);
  console.log(`title=${title}`);
  console.error(
    changed
      ? `CHANGED: ${answerChanges.length} answer changes, ${findings.length} new findings, pdf changed: ${pdfChanged}`
      : 'no change',
  );
}

if (process.argv[1]?.endsWith('watch-catalogue.ts')) main();
