// The radio groups (Bundesland, interface and translation language, theme):
// one tab stop, arrow keys between the options, and no list semantics left
// broken under the group role.
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LanguagePicker } from './LanguagePicker';
import { StatePicker } from './StatePicker';
import { Toggle } from './Toggle';
import { I18nProvider } from '@/i18n/useT';
import type { StateCode } from '@/data/states';
import type { UiLocale } from '@/types';

function wrap(node: React.ReactNode) {
  return render(<I18nProvider initialLocale="en">{node}</I18nProvider>);
}

function UiPicker({ initial = 'en' as UiLocale }) {
  const [value, setValue] = useState<UiLocale>(initial);
  return <LanguagePicker kind="ui" value={value} onChange={setValue} />;
}

const tabStops = (group: HTMLElement): HTMLElement[] =>
  [...group.querySelectorAll<HTMLElement>('[role="radio"]')].filter((el) => el.tabIndex === 0);

describe('radio groups', () => {
  it('make the checked radio the only tab stop', () => {
    wrap(<UiPicker initial="fr" />);
    const group = screen.getByRole('radiogroup');
    expect(tabStops(group)).toEqual([screen.getByRole('radio', { checked: true })]);
  });

  it('make the first radio the tab stop when none is checked', () => {
    wrap(<StatePicker value={null} onChange={() => undefined} />);
    const radios = screen.getAllByRole('radio');
    expect(tabStops(screen.getByRole('radiogroup'))).toEqual([radios[0]]);
  });

  it('move and check with the arrow keys, wrapping at the ends, with Home and End', () => {
    wrap(<UiPicker initial="en" />);
    const radios = screen.getAllByRole('radio');
    const at = (i: number) => radios[(i + radios.length) % radios.length]!;
    const checked = () => screen.getByRole('radio', { checked: true });
    const start = radios.indexOf(checked());
    checked().focus();

    fireEvent.keyDown(checked(), { key: 'ArrowDown' });
    expect(at(start + 1)).toHaveFocus();
    expect(checked()).toBe(at(start + 1));
    expect(tabStops(screen.getByRole('radiogroup'))).toEqual([at(start + 1)]);

    fireEvent.keyDown(checked(), { key: 'ArrowUp' });
    fireEvent.keyDown(checked(), { key: 'ArrowLeft' });
    expect(checked()).toBe(at(start - 1));

    fireEvent.keyDown(checked(), { key: 'End' });
    expect(checked()).toBe(at(-1));
    fireEvent.keyDown(checked(), { key: 'ArrowRight' });
    expect(checked()).toBe(at(0));
    fireEvent.keyDown(checked(), { key: 'Home' });
    expect(checked()).toBe(at(0));
  });

  it('swap Left and Right under a right-to-left page', () => {
    // The provider sets <html dir> from the UI locale; the nearest `dir` wins.
    wrap(
      <div dir="rtl">
        <UiPicker initial="en" />
      </div>,
    );
    const radios = screen.getAllByRole('radio');
    const start = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true');
    radios[start]!.focus();
    fireEvent.keyDown(radios[start]!, { key: 'ArrowLeft' });
    expect(radios[start + 1]).toHaveFocus();
    fireEvent.keyDown(radios[start + 1]!, { key: 'ArrowRight' });
    expect(radios[start]).toHaveFocus();
  });

  it('only move, not choose, in the Settings state picker, where choosing switches state', () => {
    const onChange = vi.fn();
    wrap(<StatePicker value={'BW' as StateCode} onChange={onChange} searchable />);
    const radios = screen.getAllByRole('radio');
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: 'ArrowDown' });
    expect(radios[1]).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    expect(tabStops(screen.getByRole('radiogroup'))).toEqual([radios[1]]);
  });

  it('choose on arrow in the first-run state picker', () => {
    const onChange = vi.fn();
    wrap(<StatePicker value={'BW' as StateCode} onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('are not lists: no <li> left orphaned under a radiogroup', () => {
    wrap(
      <>
        <StatePicker value={null} onChange={() => undefined} />
        <LanguagePicker kind="translation" value="off" onChange={() => undefined} />
      </>,
    );
    for (const group of screen.getAllByRole('radiogroup')) {
      expect(group.tagName).not.toBe('UL');
      expect(group.querySelector('li')).toBeNull();
    }
  });
});

describe('the state search field', () => {
  it('has a visible label, not just a placeholder', () => {
    wrap(<StatePicker value={null} onChange={() => undefined} searchable />);
    const field = screen.getByRole('searchbox', { name: 'Search Bundesländer' });
    expect(field).not.toHaveAttribute('placeholder');
    expect(field).not.toHaveAttribute('aria-label');
    expect(document.querySelector(`label[for="${field.id}"]`)).toBeVisible();
  });
});

describe('the switch', () => {
  it('draws its off track in the 3:1 control colour, not a faint tint', () => {
    wrap(<Toggle checked={false} onChange={() => undefined} label="Sound" />);
    const track = screen.getByRole('switch').firstElementChild!;
    expect(track.className).toContain('bg-[rgb(var(--color-control-off))]');
    expect(track.className).not.toMatch(/bg-fg-muted\/\d+/);
  });
});
