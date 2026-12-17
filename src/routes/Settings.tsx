// The Settings screen: language, question translations, Bundesland, practice,
// appearance, data (storage/export/import/snapshots), sync, about, and the
// scoped resets. Every group sits under its own small caps header.
//
// No save button, ever. Every control writes through `patchSettings` /
// `switchState` immediately — see `@/store`, the only write path to
// persistence. The interface language and theme already react live via
// `LocaleSync`/`ThemeSync` in `src/App.tsx`, so a single store write is all a
// control here has to do.

import { useId, useState, type ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import { useActiveState, useAppStore, useSettings } from '@/store';
import { isTtsAvailable } from '@/lib/tts';
import { Button, buttonClassName } from '@/components/ui/Button';
import { Link } from 'react-router-dom';
import { LEGAL } from '@/config/legal';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { STATES_BY_CODE, type StateCode } from '@/data/states';
import { StatePicker } from '@/components/StatePicker';
import { radioGroupProps, radioTabIndex } from '@/components/radioGroup';
import { LanguagePicker } from '@/components/LanguagePicker';
import { SettingRow } from '@/components/SettingRow';
import { Toggle } from '@/components/Toggle';
import { SyncStatusCard } from '@/components/SyncStatusCard';
import { StorageCard } from '@/components/StorageCard';
import { DangerZone } from '@/components/DangerZone';
import { PageColumn, PageTitle } from '@/components/ui/Page';
import type { Settings as SettingsType, ThemeSetting, TranslationSetting, UiLocale } from '@/types';

function patch(p: Partial<SettingsType>): void {
  void useAppStore.getState().patchSettings(p);
}

/** Every group has its small caps header, as in a native settings list. */
function Section({ titleKey, children }: { readonly titleKey: string; readonly children: ReactNode }) {
  const { t } = useT();
  const id = useId();
  return (
    <section aria-labelledby={id} className="pt-6" data-testid="settings-section">
      <h2 id={id} className="px-4 pb-1.5 text-[13px] font-medium uppercase tracking-wide text-fg-muted">
        {t(titleKey)}
      </h2>
      {children}
    </section>
  );
}

/** White rows on the grey page, hairlines between them. */
function Group({ children, className = '' }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <div className={`divide-y divide-line overflow-hidden rounded-xl bg-surface-raised ${className}`}>{children}</div>
  );
}

/** The small print under a group, as in a native settings list. */
function Note({ children }: { readonly children: ReactNode }) {
  return <p className="px-4 pt-1.5 text-[13px] text-fg-muted">{children}</p>;
}

const THEME_OPTIONS: readonly { readonly key: ThemeSetting; readonly labelKey: string }[] = [
  { key: 'light', labelKey: 'set.theme.light' },
  { key: 'dark', labelKey: 'set.theme.dark' },
  { key: 'system', labelKey: 'set.theme.system' },
];

function ThemeControl({ value }: { readonly value: ThemeSetting }) {
  const { t } = useT();
  return (
    // One tab stop; the arrows move between the three and choose.
    <div
      role="radiogroup"
      aria-label={t('set.theme')}
      className="grid grid-cols-3 gap-0.5 rounded-xl bg-line/70 p-0.5"
      {...radioGroupProps()}
    >
      {THEME_OPTIONS.map((opt, index) => {
        const selected = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={radioTabIndex(
              selected,
              index,
              THEME_OPTIONS.some((o) => o.key === value),
            )}
            onClick={() => patch({ theme: opt.key })}
            className={[
              'min-h-touch rounded-lg px-3 py-1.5 text-[13px] transition-colors',
              selected ? 'bg-surface-raised font-semibold text-fg shadow-sm' : 'font-medium text-fg',
            ].join(' ')}
          >
            {t(opt.labelKey)}
          </button>
        );
      })}
    </div>
  );
}

/** Bundesland section: shows the current state, a disclosure to change it via `StatePicker`, and the lossless-switch note. */
function StateSection() {
  const { t } = useT();
  const activeState = useActiveState();
  const [changing, setChanging] = useState(false);
  const [switchNote, setSwitchNote] = useState<string | null>(null);

  const currentName = activeState !== null ? STATES_BY_CODE[activeState].name : t('common.none');

  async function handleChange(code: StateCode) {
    const previous = activeState;
    if (previous === code) {
      setChanging(false);
      return;
    }
    await useAppStore.getState().switchState(code);
    if (previous !== null) {
      setSwitchNote(t('state.switch.note', { previous: STATES_BY_CODE[previous].name }));
    }
    setChanging(false);
  }

  return (
    <Section titleKey="set.section.state">
      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-raised px-4 py-2.5">
        <div className="min-w-0">
          <p className="text-[13px] text-fg-muted">{t('state.current')}</p>
          {/* Wraps rather than truncates: sharing a 375px row with the change
              button leaves too little width for the longer names, and this line
              is the only confirmation of which Bundesland is selected —
              "Baden-Württemberg" rendering as "Baden-Württemb…" is exactly the
              word a user is checking. */}
          <p className="break-words text-base text-fg">{currentName}</p>
        </div>
        {/* flex-none so the growing label above never squeezes the button. */}
        <div className="flex-none">
          <button
            type="button"
            aria-expanded={changing}
            onClick={() => setChanging((v) => !v)}
            className="-me-2 inline-flex min-h-touch items-center rounded-lg px-2 text-[15px] font-medium text-accent"
          >
            {t('state.change')}
          </button>
        </div>
      </div>

      {switchNote !== null && (
        <p role="status" className="px-4 pt-1.5 text-[13px] text-fg-muted">
          {switchNote}
        </p>
      )}

      {changing && (
        <div className="mt-4">
          <StatePicker value={activeState} onChange={(code) => void handleChange(code)} searchable />
        </div>
      )}
    </Section>
  );
}

/** "Send feedback": opens the in-app feedback form (`FeedbackDialog`). */
function ProblemReport() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <Button
        variant="secondary"
        tone="accent"
        className="w-full"
        data-testid="report-problem"
        onClick={() => setOpen(true)}
      >
        {t('about.report')}
      </Button>
      {open ? (
        <FeedbackDialog
          title={t('about.report')}
          subject={t('about.report.subject')}
          prompt={t('about.report.prompt')}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default function Settings() {
  const { t } = useT();
  const settings = useSettings();
  const ttsAvailable = isTtsAvailable();

  const recallFirstId = useId();
  const ttsId = useId();
  const ttsAutoplayId = useId();
  const alwaysShowTranslationId = useId();
  const mockTranslationsId = useId();

  return (
    <PageColumn>
      <PageTitle title={t('set.title')} />

      <Section titleKey="set.section.language">
        <LanguagePicker
          kind="ui"
          value={settings.uiLocale}
          onChange={(locale: UiLocale) => patch({ uiLocale: locale })}
        />
        <Note>{t('set.interfaceLanguage.desc')}</Note>
      </Section>

      <Section titleKey="set.translationLanguage">
        <LanguagePicker
          kind="translation"
          value={settings.translation}
          onChange={(setting: TranslationSetting) => patch({ translation: setting })}
        />
        <Note>{t('set.translationLanguage.desc')}</Note>

        <Group className="mt-5">
          <SettingRow
            label={t('set.alwaysShowTranslation')}
            description={t('set.alwaysShowTranslation.desc')}
            htmlFor={alwaysShowTranslationId}
            control={
              <Toggle
                id={alwaysShowTranslationId}
                checked={settings.alwaysShowTranslation}
                onChange={(v) => patch({ alwaysShowTranslation: v })}
                label={t('set.alwaysShowTranslation')}
              />
            }
          />
          <SettingRow
            label={t('set.mockTranslations')}
            description={t('set.mockTranslations.desc')}
            htmlFor={mockTranslationsId}
            control={
              <Toggle
                id={mockTranslationsId}
                checked={settings.mockTranslations}
                onChange={(v) => patch({ mockTranslations: v })}
                label={t('set.mockTranslations')}
              />
            }
          />
        </Group>
      </Section>

      <StateSection />

      <Section titleKey="set.section.practice">
        <Group>
          <SettingRow
            label={t('set.recallFirst')}
            description={t('set.recallFirst.desc')}
            htmlFor={recallFirstId}
            control={
              <Toggle
                id={recallFirstId}
                checked={settings.recallFirst}
                onChange={(v) => patch({ recallFirst: v })}
                label={t('set.recallFirst')}
              />
            }
          />
          <SettingRow
            label={t('set.tts')}
            description={ttsAvailable ? t('set.tts.desc') : t('set.tts.unavailable')}
            htmlFor={ttsId}
            control={
              <Toggle
                id={ttsId}
                checked={settings.tts}
                disabled={!ttsAvailable}
                onChange={(v) => patch({ tts: v })}
                label={t('set.tts')}
              />
            }
          />
          <SettingRow
            label={t('set.ttsAutoplay')}
            htmlFor={ttsAutoplayId}
            control={
              <Toggle
                id={ttsAutoplayId}
                checked={settings.ttsAutoplay}
                disabled={!ttsAvailable || !settings.tts}
                onChange={(v) => patch({ ttsAutoplay: v })}
                label={t('set.ttsAutoplay')}
              />
            }
          />
        </Group>
      </Section>

      <Section titleKey="set.section.appearance">
        <ThemeControl value={settings.theme} />
      </Section>

      <Section titleKey="set.section.data">
        <StorageCard />
      </Section>

      <Section titleKey="set.section.sync">
        <SyncStatusCard />
      </Section>

      {/* Two things a study aid for an official exam has to say somewhere the
          user can actually find: that we are not the authority, and where the
          questions came from. Settings is one tap from every screen, so this is
          that place. `NOTICE` at the repo root carries the same statements in
          full, but nobody reading the app sees the repo. */}
      <Section titleKey="set.section.about">
        <div className="space-y-2 rounded-xl bg-surface-raised p-4 text-sm text-fg-muted">
          <p data-testid="about-disclaimer">{t('about.disclaimer')}</p>
          <p data-testid="about-source">{t('about.source')}</p>
          <p data-testid="about-analytics">{t('about.analytics')}</p>
        </div>
        <ProblemReport />
        <a
          href={LEGAL.donate}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="donate"
          className={buttonClassName('secondary', 'mt-2 w-full', { tone: 'accent' })}
        >
          {t('about.donate')}
        </a>
        <p className="px-4 pt-1 text-center text-[13px] text-fg-muted">{t('about.donate.note')}</p>
        <p className="flex justify-center gap-4 pt-3 text-[15px]">
          <Link
            to="/legal#impressum"
            className="inline-flex min-h-touch items-center text-accent"
            data-testid="link-impressum"
          >
            {t('legal.impressum')}
          </Link>
          <Link
            to="/legal#datenschutz"
            className="inline-flex min-h-touch items-center text-accent"
            data-testid="link-privacy"
          >
            {t('legal.privacy')}
          </Link>
        </p>
      </Section>

      <Section titleKey="set.section.reset">
        <DangerZone />
      </Section>
    </PageColumn>
  );
}
