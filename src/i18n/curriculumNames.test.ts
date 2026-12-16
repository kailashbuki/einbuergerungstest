import { describe, expect, it } from 'vitest';
import { FEDERAL_WORLDS, heimatWorld } from '@/lib/curriculum';
import type { Messages } from './index';
import { levelName, worldName } from './curriculumNames';
import en from './ui.en.json';
import de from './ui.de.json';
import fr from './ui.fr.json';
import tr from './ui.tr.json';
import ru from './ui.ru.json';
import uk from './ui.uk.json';
import hi from './ui.hi.json';
import ar from './ui.ar.json';

const TABLES: Record<string, Messages> = { en, de, fr, tr, ru, uk, hi, ar };
const UI_LOCALES = Object.keys(TABLES);

/** The plain lookup `useT` does for a key the table has. */
const tFor =
  (table: Messages) =>
  (key: string): string =>
    table[key] ?? `MISSING:${key}`;

const federalLevels = FEDERAL_WORLDS.flatMap((w) => w.levels);

describe('curriculum names are localised', () => {
  it('every locale names every federal world and level', () => {
    for (const locale of UI_LOCALES) {
      const t = tFor(TABLES[locale] ?? {});
      for (const w of FEDERAL_WORLDS) expect(worldName(t, w), `${locale} ${w.id}`).not.toMatch(/^MISSING:/);
      for (const l of federalLevels) expect(levelName(t, l), `${locale} ${l.id}`).not.toMatch(/^MISSING:/);
    }
  });

  it('shows German names in German and Russian names in Russian, not the English fallback', () => {
    const world = FEDERAL_WORLDS.find((w) => w.id === 'federal-system');
    const level = federalLevels.find((l) => l.id === 'federal-system-bund-laender-gemeinden');
    expect(world && level).toBeTruthy();
    if (world === undefined || level === undefined) return;
    expect(levelName(tFor(de), level)).toBe('Bund, Länder und Gemeinden');
    expect(levelName(tFor(en), level)).toBe('Federation, states and municipalities');
    expect(worldName(tFor(ru), world)).toBe('Федерализм');
    for (const locale of UI_LOCALES.filter((l) => l !== 'en')) {
      const t = tFor(TABLES[locale] ?? {});
      const same = federalLevels.filter((l) => levelName(t, l) === l.name);
      expect(
        same.map((l) => l.id),
        locale,
      ).toEqual([]);
    }
  });

  it('falls back to the curriculum name for an id the tables do not know', () => {
    expect(levelName(tFor(de), { id: 'not-a-level', name: 'Raw name' })).toBe('Raw name');
    expect(worldName(tFor(de), { id: 'not-a-world', name: 'Raw world', heimat: false })).toBe('Raw world');
  });

  it('passes the Heimat world and level through as the state name', () => {
    const heimat = heimatWorld('BW');
    const t = tFor(ar);
    expect(worldName(t, heimat)).toBe('Baden-Württemberg');
    expect(levelName(t, heimat.levels[0]!)).toBe('Baden-Württemberg');
  });
});
