// Authored per-question help: a hint that leads toward the answer, and an
// explanation of why it is right.
//
// It lives in `src/data/help/<locale>.json`, apart from the generated question
// files: `questions.json` is rebuilt from upstream and the translation bundles
// hold hand repairs, so neither is a place to keep authored text. The German
// table is merged into each `Question` by `deck.ts`; a translation table is
// merged into its question translations when that locale loads.

import type { QuestionId, QuestionTranslation, QuestionTranslations } from '@/types';

export interface HelpEntry {
  readonly hint?: string;
  readonly explanation?: string;
}

/** As read from JSON: anything goes until `helpEntry` has checked it. */
export type HelpTable = Readonly<Record<string, unknown>>;

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** The usable part of a table entry. Missing or empty fields fall back to what the question already had. */
export function helpEntry(table: HelpTable, id: QuestionId): HelpEntry | undefined {
  const raw = table[id];
  if (typeof raw !== 'object' || raw === null) return undefined;
  const record = raw as Readonly<Record<string, unknown>>;
  const hint = nonEmpty(record['hint']);
  const explanation = nonEmpty(record['explanation']);
  if (hint === undefined && explanation === undefined) return undefined;
  return { ...(hint !== undefined ? { hint } : {}), ...(explanation !== undefined ? { explanation } : {}) };
}

/** Overlay a help table onto one locale's question translations. */
export function withHelp(translations: QuestionTranslations, table: HelpTable): QuestionTranslations {
  const out: Record<QuestionId, QuestionTranslation> = {};
  for (const [id, translation] of Object.entries(translations)) {
    const help = helpEntry(table, id);
    out[id] =
      help === undefined
        ? translation
        : {
            ...translation,
            explanation: help.explanation ?? translation.explanation,
            ...(help.hint !== undefined ? { hint: help.hint } : {}),
          };
  }
  return out;
}
