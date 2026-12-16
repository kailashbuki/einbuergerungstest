// Shared Bundesland picker. Used by BOTH the first-run wizard (step 1) and
// Settings, so it lives here rather than inside either route.
//
// Deliberate choices:
//  - No default selection. `value` may be `null`, and nothing is pre-highlighted
//    in that case. Guessing a state would silently teach the wrong 10 questions.
//  - State names stay in German. They are official proper nouns (and what the
//    user will see on every official form), so they are not translated into the
//    interface language — the same reasoning behind showing language endonyms.
//  - NO coat-of-arms images. `states.ts` has a `wappen` field, but it points at
//    the exam's *composite* illustration for that state's "which coat of arms
//    belongs to …" question — a 4-up grid of four different states' arms. Using
//    it here would show four wrong emblems per tile. There is no single-emblem
//    asset in the dataset, so the tile shows the ISO code instead. See the
//    README's known-gaps note.
//  - Logical CSS properties only, so the grid mirrors under `dir="rtl"`.

import { useId, useMemo, useState } from 'react';
import { radioGroupProps, radioTabIndex } from '@/components/radioGroup';
import { STATES, type StateCode } from '@/data/states';
import { useT } from '@/i18n/useT';

export interface StatePickerProps {
  readonly value: StateCode | null;
  readonly onChange: (state: StateCode) => void;
  /** Shows a filter box. Worth it in Settings; the wizard shows all 16 at once. */
  readonly searchable?: boolean;
  readonly className?: string;
}

/** Diacritic-insensitive contains, so typing "wurttemberg" finds Baden-Württemberg. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function StatePicker({ value, onChange, searchable = false, className }: StatePickerProps) {
  const { t } = useT();
  const [query, setQuery] = useState('');
  const searchId = useId();

  const visible = useMemo(() => {
    const needle = fold(query.trim());
    if (needle === '') return STATES;
    return STATES.filter((s) => fold(s.name).includes(needle) || fold(s.code).includes(needle));
  }, [query]);

  return (
    <div className={className}>
      {searchable && (
        <>
          {/* A visible label: a placeholder disappears as soon as you type. */}
          <label htmlFor={searchId} className="mb-1.5 block px-1 text-[13px] font-medium text-fg-muted">
            {t('state.search')}
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="mb-3 w-full rounded-xl border border-transparent bg-surface-raised px-3 py-2 text-fg placeholder:text-fg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </>
      )}

      {/* A radiogroup, not a listbox: exactly one state is active at a time and
          that is what assistive tech should announce. Plain divs, not ul/li: the
          group role would strip the list semantics anyway. One tab stop, arrows
          between states; in Settings a choice switches the state and closes the
          picker, so there the arrows only move and Space or Enter chooses. */}
      <div
        role="radiogroup"
        aria-label={t('state.label')}
        className="grid grid-cols-2 gap-2"
        {...radioGroupProps({ selectOnMove: !searchable })}
      >
        {visible.map((state, index) => {
          const selected = state.code === value;
          return (
            <div key={state.code}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={radioTabIndex(
                  selected,
                  index,
                  visible.some((s) => s.code === value),
                )}
                onClick={() => onChange(state.code)}
                className={[
                  'flex min-h-touch w-full items-center gap-2 rounded-xl p-2 text-start transition-colors',
                  selected
                    ? 'bg-accent-soft ring-2 ring-inset ring-accent'
                    : 'bg-surface-raised hover:bg-accent-soft/50',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'flex h-9 w-9 flex-none items-center justify-center rounded-lg text-xs font-bold tracking-wide',
                    selected ? 'bg-accent text-accent-fg' : 'bg-surface text-fg-muted',
                  ].join(' ')}
                >
                  {state.code}
                </span>
                <span className="min-w-0 text-fg">
                  {/* Wraps rather than truncates. In a 2-column grid at 375px each
                      tile gives the label roughly 105px, so `truncate` turned half
                      the list into "Baden-Wüntte…", "Mecklenburg-…",
                      "Nordrhein-We…" and "Schleswig-Ho…" — four states a first-run
                      user is being asked to choose between by name. Every long name
                      is hyphenated, so normal line breaking splits them after the
                      hyphen; `break-words` is the backstop for a narrower viewport
                      or a larger font scale. */}
                  <span className="block break-words text-sm font-medium leading-tight">{state.name}</span>
                  {state.isCityState && <span className="block text-xs text-fg-muted">{t('state.cityState')}</span>}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {visible.length === 0 && <p className="py-4 text-center text-sm text-fg-muted">{t('common.none')}</p>}
    </div>
  );
}
