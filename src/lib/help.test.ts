import { describe, expect, it } from 'vitest';
import { helpEntry, withHelp } from './help';
import type { QuestionTranslations } from '@/types';

const OPTIONS = { a: 'a', b: 'b', c: 'c', d: 'd' };

describe('helpEntry', () => {
  it('returns the hint and explanation of an entry', () => {
    expect(helpEntry({ F001: { hint: 'H', explanation: 'E' } }, 'F001')).toEqual({ hint: 'H', explanation: 'E' });
  });

  it('drops empty or non-string fields so the question keeps what it had', () => {
    expect(helpEntry({ F001: { hint: '  ', explanation: 'E' } }, 'F001')).toEqual({ explanation: 'E' });
    expect(helpEntry({ F001: { hint: 3, explanation: '' } }, 'F001')).toBeUndefined();
    expect(helpEntry({ F001: 'nope' }, 'F001')).toBeUndefined();
    expect(helpEntry({}, 'F001')).toBeUndefined();
  });
});

describe('withHelp', () => {
  const bundle: QuestionTranslations = {
    F001: { question: 'Q1', options: OPTIONS, explanation: 'old 1' },
    F002: { question: 'Q2', options: OPTIONS, explanation: 'old 2' },
  };

  it('replaces the explanation and adds the hint where the table has them', () => {
    const merged = withHelp(bundle, { F001: { hint: 'H1', explanation: 'new 1' } });
    expect(merged.F001).toEqual({ question: 'Q1', options: OPTIONS, explanation: 'new 1', hint: 'H1' });
    expect(merged.F002).toEqual(bundle.F002);
  });

  it('keeps the old explanation when only a hint is authored', () => {
    expect(withHelp(bundle, { F002: { hint: 'H2' } }).F002).toEqual({ ...bundle.F002, hint: 'H2' });
  });

  it('never adds questions the bundle does not have', () => {
    expect(Object.keys(withHelp(bundle, { F999: { hint: 'H' } }))).toEqual(['F001', 'F002']);
  });
});
