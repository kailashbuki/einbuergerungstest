// The first-run wizard: up to four steps, one required decision, no marketing.
//
// Why this screen is the way it is
// ────────────────────────────────
//  0. The sync step exists ONLY when Firebase is configured, and it is the one
//     step that asks for nothing: its own forward action is the final CTA, so
//     sign-in is a button *inside* the step rather than the way past it. A fork
//     with no Firebase project of its own never sees a fourth step at all,
//     rather than a dead end — which is why the step count is computed, not a
//     constant.
//  1. It is the ONLY exit from the onboarding gate. `useNeedsOnboarding()` is
//     `hydrated && (!onboarded || state === null)`, and every other route
//     redirects here while that is true. So the single most important property
//     of this file is that the final CTA persists `{ state, onboarded: true }`
//     before navigating — otherwise the user is trapped in a loop forever.
//  2. Bundesland is required and has NO default. Guessing would silently teach
//     the wrong 10 state questions, so the forward action stays disabled (with a
//     visible reason) until the user actively picks one.
//  3. Language choices take effect IMMEDIATELY, not on finish. Each tap writes
//     to the store, `App.tsx`'s `LocaleSync` pushes `settings.uiLocale` into the
//     i18n provider, and the remaining steps are therefore already in the user's
//     language. That is also why the selected values are read back out of
//     `useSettings()` instead of being mirrored in local component state: the
//     store is the single source of truth the moment the user taps.
//  4. `state` is written early too (harmless — progress is keyed by question id,
//     never by state), but `onboarded: true` is written ONLY by the final CTA,
//     so the gate cannot let anyone escape mid-wizard.
//
//  5. Each step is its own history entry (the step number rides in the entry's
//     state), so the browser's or Android's Back goes to the previous step
//     instead of out of the app. The address the gate sent the user away from
//     (a deep link such as /mock) rides along too, and finishing goes there.
//
// Layout: mobile-first at 375px, the forward action pinned to the bottom thumb
// zone, own safe-area padding (this route renders outside `Layout`, so there is
// no header or bottom nav to inherit it from). Logical properties only, so the
// whole screen mirrors under `dir="rtl"` with no RTL-specific overrides.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LanguagePicker } from '@/components/LanguagePicker';
import { StatePicker } from '@/components/StatePicker';
import { Button } from '@/components/ui/Button';
import { BRAND_LINE, PAGE_COLUMN } from '@/components/ui/Page';
import type { StateCode } from '@/data/states';
import { detectTranslationLocale, detectUiLocale } from '@/i18n/index';
import { useT } from '@/i18n/useT';
import { allLevels, curriculumFor } from '@/lib/curriculum';
import { isFirebaseConfigured } from '@/lib/firebase';
import { getSyncAdapter, syncNow } from '@/lib/sync/driver';
import { useAppStore, useHydrated, useNeedsOnboarding, useSettings } from '@/store';
import type { SyncAccount, TranslationSetting, UiLocale } from '@/types';

/** 1 = Bundesland (required), 2 = interface language, 3 = question translations, 4 = sync (only when configured). */
type Step = 1 | 2 | 3 | 4;

const SYNC_STEP: Step = 4;

const HEADING_ID = 'onb-heading';
const REQUIRED_ID = 'onb-state-required';

/** What a wizard history entry carries: its step, and where the user was headed. */
interface OnboardingEntry {
  readonly step?: unknown;
  readonly from?: unknown;
}

/**
 * The deep link the onboarding gate interrupted, if any: an in-app path (with
 * its search and hash) other than the home screen and the wizard itself.
 */
function returnPath(from: unknown): string | null {
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return null;
  const pathname = from.split(/[?#]/)[0]!;
  if (pathname === '/' || pathname === '/onboarding') return null;
  return from;
}

/**
 * Where the CTA lands without a deep link: the first level of the first world of the chosen state's
 * curriculum. Falls back to the dashboard rather than throwing — a broken
 * curriculum must not strand a user who has already done everything asked of
 * them.
 */
function firstLevelPath(state: StateCode): string {
  try {
    const worlds = curriculumFor(state).worlds;
    const firstLevel = worlds[0]?.levels[0] ?? allLevels(state)[0];
    if (firstLevel === undefined) return '/';
    return `/level/${encodeURIComponent(firstLevel.id)}`;
  } catch (err) {
    console.error('[onboarding] could not derive a first level; entering the dashboard instead', err);
    return '/';
  }
}

export default function Onboarding() {
  const { t } = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const hydrated = useHydrated();
  const needsOnboarding = useNeedsOnboarding();
  const settings = useSettings();
  const hydrate = useAppStore((s) => s.hydrate);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const switchState = useAppStore((s) => s.switchState);

  const entry = (location.state ?? {}) as OnboardingEntry;
  const from = entry.from;
  const [finishing, setFinishing] = useState(false);
  const [account, setAccount] = useState<SyncAccount | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const seeded = useRef(false);

  // Sampled once: the config is a compile-time constant, so this cannot change
  // while the wizard is open.
  const syncAvailable = isFirebaseConfigured();
  const totalSteps = syncAvailable ? 4 : 3;

  // The step is the history entry's. Never past the last step, and never past
  // step 1 without a Bundesland (say, a reload after resetting everything).
  const askedStep = typeof entry.step === 'number' && Number.isInteger(entry.step) ? entry.step : 1;
  const step = (settings.state === null ? 1 : Math.min(Math.max(1, askedStep), totalSteps)) as Step;
  const toStep = useCallback(
    (next: Step) => {
      navigate('.', { state: { step: next, from } satisfies OnboardingEntry });
    },
    [navigate, from],
  );

  // Idempotent: `App` already calls this on boot, but the wizard must also work
  // when it is the very first thing mounted (deep link, or a unit test).
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  /**
   * Seed the two language settings from the browser once, so steps 2 and 3 open
   * pre-selected and *skipping them keeps the detected value* instead of
   * blanking it.
   *
   * Guarded by `updatedAt === 0`, which is only true when settings have never
   * been written on this device. That makes the seed a genuine first-run
   * default: it can never overwrite a choice the user already made, not even if
   * they reload halfway through the wizard.
   */
  useEffect(() => {
    if (!hydrated || seeded.current) return;
    seeded.current = true;
    if (settings.onboarded || settings.updatedAt !== 0) return;
    void patchSettings({ uiLocale: detectUiLocale(), translation: detectTranslationLocale() });
  }, [hydrated, settings.onboarded, settings.updatedAt, patchSettings]);

  // Each step replaces the whole screen, so move focus to the new heading:
  // screen readers announce it and keyboard users don't get dropped at the top
  // of the document.
  // (Also once the settings have loaded: the first heading only exists then.)
  useEffect(() => {
    headingRef.current?.focus();
  }, [step, hydrated]);

  const chooseState = useCallback(
    (state: StateCode) => {
      // Writing `state` now is deliberate and safe; `onboarded` stays false.
      void switchState(state);
    },
    [switchState],
  );

  const chooseUiLocale = useCallback(
    (uiLocale: UiLocale) => {
      // Immediate, not batched: the rest of the wizard renders in this language.
      void patchSettings({ uiLocale });
    },
    [patchSettings],
  );

  const chooseTranslation = useCallback(
    (translation: TranslationSetting) => {
      void patchSettings({ translation });
    },
    [patchSettings],
  );

  // If Firebase restored a session from an earlier visit, say so instead of
  // offering a sign-in button the user has already used. Cheap: the adapter is
  // shared with the app-level background sync, which has usually already run.
  useEffect(() => {
    if (!syncAvailable || step !== SYNC_STEP || account !== null) return undefined;
    let live = true;
    void getSyncAdapter().then((adapter) => {
      const existing = adapter.account();
      if (live && existing !== null) setAccount(existing);
    });
    return () => {
      live = false;
    };
  }, [syncAvailable, step, account]);

  /**
   * Sign in from the wizard. Deliberately does NOT advance the step: the user
   * came here to start studying, and the forward action stays the same whether
   * they sign in, fail to, or ignore it entirely.
   *
   * The `syncNow()` afterwards is what makes this worth offering on first run —
   * a returning user setting up a second device gets their existing progress
   * pulled down before they answer a single question.
   */
  const handleSignIn = useCallback(async () => {
    setSigningIn(true);
    setSignInFailed(false);
    try {
      const adapter = await getSyncAdapter();
      await adapter.signIn();
      const signedIn = adapter.account();
      // `null` here is the dismissed-popup case, which the adapter reports
      // without throwing. Not an error, so say nothing.
      if (signedIn === null) return;
      setAccount(signedIn);
      await syncNow();
    } catch (err) {
      console.warn('[onboarding] sign-in did not complete', err);
      setSignInFailed(true);
    } finally {
      setSigningIn(false);
    }
  }, []);

  /**
   * The one terminal action. Persists `onboarded: true` and only then navigates,
   * because `/` re-evaluates the gate on every render and would bounce us
   * straight back here if the write were still in flight.
   */
  const finish = useCallback(async () => {
    const state = settings.state;
    if (state === null || finishing) return;
    setFinishing(true);
    try {
      await patchSettings({ state, onboarded: true });
      navigate(returnPath(from) ?? firstLevelPath(state), { replace: true });
    } catch (err) {
      // The write failed, so `onboarded` is still false and the gate would send
      // the user right back. Stay put and let them tap again.
      console.error('[onboarding] could not save the first-run settings', err);
      setFinishing(false);
    }
  }, [settings.state, finishing, patchSettings, navigate, from]);

  // The on-screen Back is the browser's Back: one history, one meaning. A step
  // opened without its earlier entries (a reload, say) goes to the step before
  // it instead of leaving the app.
  const goBack = useCallback(() => {
    if (step <= 1) return;
    if (location.key !== 'default' && askedStep === step) navigate(-1);
    else navigate('.', { replace: true, state: { step: step - 1, from } satisfies OnboardingEntry });
  }, [step, askedStep, location.key, navigate, from]);

  const goNext = useCallback(() => {
    if (step >= totalSteps) {
      void finish();
      return;
    }
    toStep((step + 1) as Step);
  }, [step, totalSteps, finish, toStep]);

  // Skipping the last step has nowhere left to go, so it lands on the same
  // terminal action as the CTA. There is still exactly one *call to action*;
  // skip is the quiet way past an optional choice, and it keeps the seeded
  // default rather than blanking it.
  const skip = useCallback(() => {
    if (step >= totalSteps) {
      void finish();
      return;
    }
    toStep((step + 1) as Step);
  }, [step, totalSteps, finish, toStep]);

  // Settings have not been read from IndexedDB yet; rendering pickers now would
  // show defaults that are about to be replaced.
  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface p-6 text-fg-muted">
        {t('common.loading')}
      </div>
    );
  }

  // Done already (Back from where the wizard finished lands on one of its
  // entries): there is nothing left to ask, so go on into the app.
  if (!needsOnboarding && !finishing) return <Navigate to={returnPath(from) ?? '/'} replace />;

  const stateChosen = settings.state !== null;
  const isLastStep = step >= totalSteps;
  const blocked = step === 1 && !stateChosen;

  return (
    <div className="flex min-h-screen flex-col bg-surface text-fg">
      <header className="border-b border-line pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className={PAGE_COLUMN}>
          <p lang="de" dir="ltr" className={`${BRAND_LINE} text-start`} data-testid="brand">
            {t('app.name')}
          </p>
          <p data-testid="onb-step" className="text-sm font-medium text-fg-muted">
            {t('onb.step', { current: step, total: totalSteps })}
          </p>
          {/* Decorative: the sentence above already says where we are. A block in
            normal flow fills from the inline start, so it mirrors under RTL. */}
          <div aria-hidden="true" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${(step / totalSteps) * 100}%` }}
            />
          </div>
        </div>
      </header>

      <main className={`${PAGE_COLUMN} flex-1 py-5`}>
        {step === 1 && (
          <section aria-labelledby={HEADING_ID}>
            <h1 id={HEADING_ID} ref={headingRef} tabIndex={-1} className="text-[28px] font-bold leading-tight text-fg">
              {t('onb.welcome.title')}
            </h1>
            <p className="mt-2 text-fg-muted">{t('onb.welcome.body')}</p>

            <h2 className="mt-6 text-lg font-semibold text-fg">{t('onb.state.title')}</h2>
            <p className="mt-1 text-sm text-fg-muted">{t('onb.state.desc')}</p>

            {/* No `searchable`: all 16 fit on one first-run screen, and a filter
                box would be one more thing to understand before starting. */}
            <StatePicker className="mt-4" value={settings.state} onChange={chooseState} />
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby={HEADING_ID}>
            <h1 id={HEADING_ID} ref={headingRef} tabIndex={-1} className="text-[28px] font-bold leading-tight text-fg">
              {t('onb.ui.title')}
            </h1>
            <p className="mt-2 text-fg-muted">{t('onb.ui.desc')}</p>
            <LanguagePicker kind="ui" className="mt-4" value={settings.uiLocale} onChange={chooseUiLocale} />
          </section>
        )}

        {step === 3 && (
          <section aria-labelledby={HEADING_ID}>
            <h1 id={HEADING_ID} ref={headingRef} tabIndex={-1} className="text-[28px] font-bold leading-tight text-fg">
              {t('onb.translation.title')}
            </h1>
            <p className="mt-2 text-fg-muted">{t('onb.translation.desc')}</p>
            {/* `kind="translation"` renders "Off — German only" as an explicit
                first row, so studying in German is a visible choice. */}
            <LanguagePicker
              kind="translation"
              className="mt-4"
              value={settings.translation}
              onChange={chooseTranslation}
            />
          </section>
        )}

        {syncAvailable && step === SYNC_STEP && (
          <section aria-labelledby={HEADING_ID}>
            <h1 id={HEADING_ID} ref={headingRef} tabIndex={-1} className="text-[28px] font-bold leading-tight text-fg">
              {t('onb.sync.title')}
            </h1>
            <p className="mt-2 text-fg-muted">{t('onb.sync.desc')}</p>

            {/* `onb.sync.desc` is forward-looking ("your progress follows you").
                On a first run there is usually nothing to upload yet — but this
                wizard is also reachable by someone who studied for weeks before
                a Firebase project existed, and the first sync cycle uploads the
                *whole* local document. Disclose that where the decision is made,
                not afterwards. Shown only while signed out, i.e. only while the
                button below is still the pending action. */}
            {account === null && (
              <p className="mt-2 text-sm text-fg-muted" data-testid="onb-upload-notice">
                {t('sync.uploadNotice')}
              </p>
            )}

            {account === null ? (
              <Button
                variant="secondary"
                className="mt-4 w-full"
                data-testid="onb-signin"
                onClick={() => void handleSignIn()}
                disabled={signingIn}
              >
                {signingIn ? t('sync.status.syncing') : t('sync.signIn')}
              </Button>
            ) : (
              /* `role="status"` so the outcome is announced: the sign-in popup
                 takes focus away and brings it back, and a silent visual change
                 would be missed. */
              <p
                role="status"
                className="mt-4 rounded-xl bg-surface-raised p-3 text-sm text-fg"
                data-testid="onb-signedin"
              >
                {t('onb.sync.signedIn', {
                  account: account.email ?? account.displayName ?? account.uid,
                })}
              </p>
            )}

            {signInFailed && (
              <p role="status" className="mt-3 text-sm text-wrong">
                {t('onb.sync.error')}
              </p>
            )}
          </section>
        )}
      </main>

      {/* The same footer on every step: pinned to the thumb zone, a line of
          plain small print over the buttons. On step 1, before a Bundesland is
          chosen, that line says what the button is waiting for. */}
      <footer className="sticky bottom-0 border-t border-line bg-surface/95 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
        <div className={PAGE_COLUMN}>
          {blocked ? (
            <p id={REQUIRED_ID} className="mb-3 text-xs text-fg-muted" data-testid="onb-footnote">
              {t('onb.state.required')}
            </p>
          ) : (
            // On every other step: none of this is permanent.
            <p className="mb-3 text-xs text-fg-muted" data-testid="onb-footnote">
              {t('onb.notPermanent')}
            </p>
          )}

          <div className="flex items-center gap-2">
            {step > 1 && (
              <Button variant="ghost" data-testid="onb-back" onClick={goBack}>
                {t('onb.back')}
              </Button>
            )}
            {step > 1 && (
              <Button variant="secondary" data-testid="onb-skip" onClick={skip}>
                {t('onb.skip')}
              </Button>
            )}
            <Button
              variant="primary"
              className="flex-1"
              data-testid="onb-primary"
              onClick={goNext}
              disabled={blocked || finishing}
              aria-describedby={blocked ? REQUIRED_ID : undefined}
            >
              {isLastStep ? t('onb.cta') : t('onb.next')}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
