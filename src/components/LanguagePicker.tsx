// Shared language picker, used by BOTH the first-run wizard (steps 2 and 3) and
// Settings, so it lives here rather than inside either route.
//
// Two independent settings share this component:
//  - `kind="ui"`     — the interface language (8 locales, includes German).
//  - `kind="translation"` — the language question text is translated into
//    (7 locales, plus an explicit "Off — German only" choice). German is the
//    source language and is therefore never a translation target.
//
// Every language is labelled with its ENDONYM (its own name in its own script),
// never translated into the active interface language. Each option carries its
// own `lang`/`dir`/font class, so the Arabic entry renders right-to-left in
// correct Naskh even while the surrounding page is left-to-right English —
// `dir` is per-block, not per-document.

import { LOCALE_INFO, TRANSLATION_LOCALES, UI_LOCALES } from '@/i18n/locales';
import { dirFor, fontClassFor } from '@/i18n/dir';
import { useT } from '@/i18n/useT';
import { radioGroupProps, radioTabIndex } from '@/components/radioGroup';
import type { TranslationLocale, TranslationSetting, UiLocale } from '@/types';

interface CommonProps {
  readonly className?: string;
}

export interface UiLanguagePickerProps extends CommonProps {
  readonly kind: 'ui';
  readonly value: UiLocale;
  readonly onChange: (locale: UiLocale) => void;
}

export interface TranslationLanguagePickerProps extends CommonProps {
  readonly kind: 'translation';
  readonly value: TranslationSetting;
  readonly onChange: (setting: TranslationSetting) => void;
}

export type LanguagePickerProps = UiLanguagePickerProps | TranslationLanguagePickerProps;

function Row({
  selected,
  tabIndex,
  onSelect,
  label,
  lang,
  dir,
  fontClass,
  hint,
}: {
  readonly selected: boolean;
  readonly tabIndex: 0 | -1;
  readonly onSelect: () => void;
  readonly label: string;
  readonly lang?: string;
  readonly dir?: 'ltr' | 'rtl';
  readonly fontClass?: string;
  readonly hint?: string;
}) {
  return (
    <div>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        tabIndex={tabIndex}
        onClick={onSelect}
        className={[
          'flex min-h-touch w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition-colors',
          selected ? 'bg-accent-soft/60' : 'hover:bg-surface',
        ].join(' ')}
      >
        <span className="min-w-0">
          {/* The label carries its own lang/dir/font so a right-to-left endonym
              renders correctly inside a left-to-right list. */}
          <span
            lang={lang}
            dir={dir}
            className={['block truncate text-base text-fg', fontClass].filter(Boolean).join(' ')}
          >
            {label}
          </span>
          {hint !== undefined && <span className="block text-xs text-fg-muted">{hint}</span>}
        </span>
        {/* Selected: a check, as in a native grouped list. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className={['h-5 w-5 flex-none text-accent', selected ? '' : 'invisible'].join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </button>
    </div>
  );
}

const GROUP = 'divide-y divide-line overflow-hidden rounded-xl bg-surface-raised';

export function LanguagePicker(props: LanguagePickerProps) {
  const { t } = useT();

  if (props.kind === 'ui') {
    return (
      <div
        role="radiogroup"
        aria-label={t('set.interfaceLanguage')}
        className={[GROUP, props.className].filter(Boolean).join(' ')}
        {...radioGroupProps()}
      >
        {UI_LOCALES.map((locale: UiLocale, index) => (
          <Row
            key={locale}
            selected={props.value === locale}
            tabIndex={radioTabIndex(props.value === locale, index, UI_LOCALES.includes(props.value))}
            onSelect={() => props.onChange(locale)}
            label={LOCALE_INFO[locale].endonym}
            lang={LOCALE_INFO[locale].bcp47}
            dir={dirFor(locale)}
            fontClass={fontClassFor(locale)}
          />
        ))}
      </div>
    );
  }

  return (
    // Plain divs, not ul/li: the radiogroup role would strip the list semantics.
    // One tab stop for the group; the arrows move (and choose) within it.
    <div
      role="radiogroup"
      aria-label={t('set.translationLanguage')}
      className={[GROUP, props.className].filter(Boolean).join(' ')}
      {...radioGroupProps()}
    >
      {/* "Off" comes first and is a real, explicitly-labelled choice rather than
          an empty state, because studying in German only is a legitimate goal. */}
      <Row
        selected={props.value === 'off'}
        // The tab stop unless a language is chosen.
        tabIndex={TRANSLATION_LOCALES.some((l) => l === props.value) ? -1 : 0}
        onSelect={() => props.onChange('off')}
        label={t('set.translationLanguage.off')}
        hint={t('set.translationLanguage.off.hint')}
      />
      {TRANSLATION_LOCALES.map((locale: TranslationLocale) => (
        <Row
          key={locale}
          selected={props.value === locale}
          tabIndex={props.value === locale ? 0 : -1}
          onSelect={() => props.onChange(locale)}
          label={LOCALE_INFO[locale].endonym}
          lang={LOCALE_INFO[locale].bcp47}
          dir={dirFor(locale)}
          fontClass={fontClassFor(locale)}
        />
      ))}
    </div>
  );
}
