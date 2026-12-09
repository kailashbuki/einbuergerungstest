// The authored help must cover every question in every language, and a hint
// must never simply state the answer.
import { describe, expect, it } from 'vitest';
import { allQuestions } from '@/lib/deck';
import { TRANSLATION_LOCALES } from '@/i18n/locales';
import { loadQuestionTranslations } from '@/i18n';

const PLACEHOLDER = 'Wichtige Frage für das Leben in Deutschland';
const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();

describe('question help', () => {
  const questions = allQuestions();

  it('gives every question a German hint and a real explanation', () => {
    for (const q of questions) {
      expect(q.hint, q.id).toBeTruthy();
      expect(q.explanation.startsWith(PLACEHOLDER), q.id).toBe(false);
    }
  });

  it('never puts the correct answer itself into a German hint', () => {
    const giveAways = questions.filter((q) => {
      const answer = norm(q.options[q.solution]);
      return answer.length >= 4 && norm(q.hint ?? '').includes(answer);
    });
    expect(giveAways.map((q) => q.id)).toEqual([]);
  });

  it.each(TRANSLATION_LOCALES)('has a hint and explanation for every question in %s', async (locale) => {
    const translations = await loadQuestionTranslations(locale);
    expect(translations).not.toBeNull();
    const missing = questions.filter((q) => {
      const t = translations?.[q.id];
      return !t?.hint?.trim() || !t.explanation.trim();
    });
    expect(missing.map((q) => q.id)).toEqual([]);
  });
});
