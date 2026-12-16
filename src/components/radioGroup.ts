// Keyboard behaviour for a group of `role="radio"` buttons, per the WAI-ARIA
// radio group pattern: the group is ONE tab stop (the checked radio, or the
// first one when none is checked), and the arrow keys move between the radios.
//
// Usage: spread `radioGroupProps(options)` on the `role="radiogroup"` element and
// give every radio `tabIndex={radioTabIndex(selected, index, anySelected)}`.
//
// Arrows follow the reading direction: under `dir="rtl"` ArrowLeft is "next".
// Up/Down are always previous/next. Home and End jump to the ends; movement wraps.

import type { KeyboardEvent } from 'react';

export interface RadioGroupOptions {
  /**
   * `true` (the pattern's default): moving also checks the radio, i.e. clicks it.
   * `false`: moving only moves focus and Space/Enter checks, for a group whose
   * choice has a heavy side effect (switching the Bundesland closes the picker).
   */
  readonly selectOnMove?: boolean;
}

/** The one radio that is in the tab order. */
export function radioTabIndex(selected: boolean, index: number, anySelected: boolean): 0 | -1 {
  if (anySelected) return selected ? 0 : -1;
  return index === 0 ? 0 : -1;
}

function radiosIn(group: HTMLElement): HTMLElement[] {
  return [...group.querySelectorAll<HTMLElement>('[role="radio"]')].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
  );
}

export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>, options: RadioGroupOptions = {}): void {
  const { selectOnMove = true } = options;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const group = event.currentTarget;
  const radios = radiosIn(group);
  if (radios.length === 0) return;
  const from = radios.findIndex((el) => el === event.target || el.contains(event.target as Node));
  if (from === -1) return;

  // The nearest `dir` wins (the page sets it on <html>); computed style is the backstop.
  const nearestDir = group.closest('[dir]')?.getAttribute('dir');
  const rtl =
    nearestDir !== undefined && nearestDir !== null
      ? nearestDir === 'rtl'
      : getComputedStyle(group).direction === 'rtl';
  let to: number;
  switch (event.key) {
    case 'ArrowDown':
      to = from + 1;
      break;
    case 'ArrowUp':
      to = from - 1;
      break;
    case 'ArrowRight':
      to = rtl ? from - 1 : from + 1;
      break;
    case 'ArrowLeft':
      to = rtl ? from + 1 : from - 1;
      break;
    case 'Home':
      to = 0;
      break;
    case 'End':
      to = radios.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  const target = radios[(to + radios.length) % radios.length]!;
  // Keep the single tab stop on the radio that has focus, even before React
  // re-renders (and when moving does not check it).
  for (const el of radios) el.tabIndex = el === target ? 0 : -1;
  target.focus();
  if (selectOnMove) target.click();
}

/** Props for the `role="radiogroup"` element. */
export function radioGroupProps(options: RadioGroupOptions = {}): {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
} {
  return { onKeyDown: (event) => handleRadioGroupKeyDown(event, options) };
}
