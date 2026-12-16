import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import type { UiLocale } from '@/types';
import { EN_MESSAGES, type Messages } from './index';
import { I18nContext, interpolate, isolateBidi, useT, type TParams } from './useT';
import ru from './ui.ru.json';
import uk from './ui.uk.json';
import ar from './ui.ar.json';
import de from './ui.de.json';

afterEach(() => cleanup());

const TABLES: Partial<Record<UiLocale, Messages>> = { en: EN_MESSAGES, ru, uk, ar, de };

/** Runs `t` with `locale`'s shipped table as the active one. */
function tIn(locale: UiLocale, key: string, params?: TParams): string {
  let out = '';
  function Probe() {
    out = useT().t(key, params);
    return null;
  }
  const value = { uiLocale: locale, setUiLocale: () => {}, messages: TABLES[locale] ?? EN_MESSAGES, ready: true };
  render(createElement(I18nContext.Provider, { value }, createElement(Probe)));
  cleanup();
  return out;
}

const FSI = '⁨';
const PDI = '⁩';

describe('plural variants', () => {
  it('English: one for 1, the base for everything else', () => {
    expect(tIn('en', 'worlds.levelCount', { count: 1 })).toBe('1 question');
    expect(tIn('en', 'worlds.levelCount', { count: 12 })).toBe('12 questions');
    expect(tIn('en', 'worlds.levelCount', { count: 0 })).toBe('0 questions');
    expect(tIn('en', 'done.drillMistakes', { count: 1 })).toBe('Practise the one you missed');
    expect(tIn('en', 'done.drillMistakes', { count: 3 })).toBe('Practise the 3 you missed');
  });

  it('Russian: one (1, 21), few (2–4, 22), many (5–20, 11)', () => {
    expect(tIn('ru', 'dash.streak.days', { count: 1 })).toBe('1 день');
    expect(tIn('ru', 'dash.streak.days', { count: 21 })).toBe('21 день');
    expect(tIn('ru', 'dash.streak.days', { count: 3 })).toBe('3 дня');
    expect(tIn('ru', 'dash.streak.days', { count: 22 })).toBe('22 дня');
    expect(tIn('ru', 'dash.streak.days', { count: 5 })).toBe('5 дней');
    expect(tIn('ru', 'dash.streak.days', { count: 11 })).toBe('11 дней');
    // "около" takes the genitive: одного занятия, but двух / пяти занятий.
    expect(tIn('ru', 'dash.hero.sessions', { count: 21 })).toBe('Ещё около 21 занятия до готовности');
    expect(tIn('ru', 'dash.hero.sessions', { count: 3 })).toBe('Ещё около 3 занятий до готовности');
  });

  it('Ukrainian: one / few / many', () => {
    expect(tIn('uk', 'dash.streak.days', { count: 1 })).toBe('1 день');
    expect(tIn('uk', 'dash.streak.days', { count: 2 })).toBe('2 дні');
    expect(tIn('uk', 'dash.streak.days', { count: 7 })).toBe('7 днів');
  });

  it('Arabic: zero, one, two, few, many and other each get their own form', () => {
    const n = (count: number) => new Intl.NumberFormat('ar').format(count);
    expect(tIn('ar', 'worlds.levelCount', { count: 0 })).toBe(`${n(0)} سؤال`);
    expect(tIn('ar', 'worlds.levelCount', { count: 1 })).toBe('سؤال واحد');
    expect(tIn('ar', 'worlds.levelCount', { count: 2 })).toBe('سؤالان');
    expect(tIn('ar', 'worlds.levelCount', { count: 3 })).toBe(`${n(3)} أسئلة`);
    expect(tIn('ar', 'worlds.levelCount', { count: 11 })).toBe(`${n(11)} سؤالًا`);
    expect(tIn('ar', 'worlds.levelCount', { count: 100 })).toBe(`${n(100)} سؤال`);
  });

  it('a pre-formatted string count picks no variant, so call sites must pass numbers', () => {
    expect(tIn('en', 'worlds.levelCount', { count: '1' })).toBe('1 questions');
  });
});

describe('bidi isolation of interpolated values', () => {
  it('isolates Latin text and leaves numbers, Arabic and sentinels alone', () => {
    expect(isolateBidi('Baden-Württemberg')).toBe(`${FSI}Baden-Württemberg${PDI}`);
    expect(isolateBidi('a@b.de')).toBe(`${FSI}a@b.de${PDI}`);
    expect(isolateBidi('١٢')).toBe('١٢');
    expect(isolateBidi('42')).toBe('42');
    expect(isolateBidi('الدستور')).toBe('الدستور');
    expect(isolateBidi('\u0000')).toBe('\u0000');
    // Idempotent: a value that went through once is not wrapped twice.
    expect(isolateBidi(isolateBidi('Bayern'))).toBe(`${FSI}Bayern${PDI}`);
  });

  it('interpolate isolates string values only when asked to (RTL)', () => {
    expect(interpolate('{state}.', 'ar', { state: 'Bayern' }, true)).toBe(`${FSI}Bayern${PDI}.`);
    expect(interpolate('{state}.', 'en-US', { state: 'Bayern' }, false)).toBe('Bayern.');
  });

  it('t() isolates a German state name in the Arabic UI, and not in an LTR one', () => {
    const arText = tIn('ar', 'state.reset.state', { state: 'Baden-Württemberg' });
    expect(arText).toContain(`${FSI}Baden-Württemberg${PDI}`);
    expect(tIn('de', 'state.reset.state', { state: 'Baden-Württemberg' })).toBe('Nur Baden-Württemberg zurücksetzen');
  });
});
