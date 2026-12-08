// The Drill launcher: "what should I drill right now?"
//
// Order on the page:
//   1. Questions seen — overall coverage of the active deck.
//   2. Due for review — the primary action, saying exactly how many it starts.
//   3. Questions per drill — 10 / 20 / 33, applied to every link below.
//   4. Sets — new, nemesis, flagged, mixed. An empty set is shown greyed out
//      with what would fill it, never as a card with a dead-end link.
//   5. By topic — one row per topic with its size, strength and coverage.
//
// This screen only counts and links; it never builds or runs a session. The
// runner at `/drill/run` reads everything back out of the URL:
//
//   /drill/run?scope=due|new|nemesis|flagged|all&size=<n>
//   /drill/run?scope=category&category=<url-encoded CategoryId>&size=<n>
//
// The `category` value is the stable `CategoryId` slug, not its display label,
// and still goes through `encodeURIComponent`: the contract is "url-encoded",
// not "url-safe by luck".
//
// The size choice is deliberately per visit (component state), not a stored
// setting: persisting it would add a field to the saved document.

import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { useActiveState, useHydrated, useProgress } from '@/store';
import { activeDeck } from '@/lib/deck';
import { buildNemesis, DEFAULT_DRILL_SIZE, dueForReview } from '@/lib/scheduler';
import { categoryStrength } from '@/lib/mastery';

/** 33 is the real exam's length. */
export const DRILL_SIZES = [DEFAULT_DRILL_SIZE, 20, 33] as const;

function drillHref(scope: string, size: number, category?: string): string {
  const params = new URLSearchParams({ scope });
  if (category !== undefined) params.set('category', category);
  params.set('size', String(size));
  return `/drill/run?${params.toString()}`;
}

function DrillSkeleton({ loadingLabel }: { readonly loadingLabel: string }) {
  return (
    <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4" aria-busy="true">
      <p className="sr-only">{loadingLabel}</p>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-surface-raised" />
      ))}
    </div>
  );
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0 text-fg-muted rtl:-scale-x-100"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path d="m8 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SetIcon({ path, muted }: { readonly path: string; readonly muted: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${muted ? 'bg-surface text-fg-muted' : 'bg-accent/10 text-accent'}`}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

const ICONS = {
  new: 'M10 4v12M4 10h12',
  nemesis: 'M10 6v5M10 14h.01M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0',
  flagged: 'm10 3 2.2 4.5 4.8.7-3.5 3.4.8 4.9L10 14.2l-4.3 2.3.8-4.9L3 8.2l4.8-.7z',
  all: 'M4 7h12M4 13h12',
} as const;

interface SetRowProps {
  readonly testId: string;
  readonly to: string;
  readonly title: string;
  readonly detail: string;
  readonly count: number;
  readonly icon: string;
}

/** One drillable set. With nothing in it, it stays visible but is not a link. */
function SetRow({ testId, to, title, detail, count, icon }: SetRowProps) {
  const { formatNumber } = useT();
  const empty = count === 0;
  const body: ReactNode = (
    <>
      <SetIcon path={icon} muted={empty} />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-medium ${empty ? 'text-fg-muted' : 'text-fg'}`}>{title}</span>
        <span className="block text-xs text-fg-muted">{detail}</span>
      </span>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${empty ? 'text-fg-muted' : 'text-fg'}`}>
        {formatNumber(count)}
      </span>
      {empty ? <span aria-hidden="true" className="w-4 shrink-0" /> : <Chevron />}
    </>
  );
  return (
    <li data-testid={testId}>
      {empty ? (
        <div className="flex min-h-touch items-center gap-3 py-2.5">{body}</div>
      ) : (
        <Link to={to} className="flex min-h-touch items-center gap-3 py-2.5">
          {body}
        </Link>
      )}
    </li>
  );
}

/** Fills of the topic coverage bar, shared with the swatches in the text below it. */
const COVERAGE = { mastered: 'bg-mastered', seen: 'bg-accent/30 dark:bg-accent/45' } as const;

/** Stand-in for the number, so a translation can put it anywhere in the sentence. */
const MARK = '\u0000';

/**
 * "32 seen" with the number bold and a swatch matching its bar segment. The
 * number is spliced into the translated template at `{count}`, so locales that
 * put it last ("Просмотрено: 32") keep their own word order. Text stays in the
 * ink colour; only the swatch wears the data colour.
 */
function CoverageFigure({ swatch, template, value }: { readonly swatch: string; readonly template: string; readonly value: string }) {
  const [before = '', after = ''] = template.split(MARK);
  return (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-sm ${swatch}`} />
      <span>
        {before}
        <strong className="font-semibold tabular-nums text-fg">{value}</strong>
        {after}
      </span>
    </span>
  );
}

export default function Drill() {
  const { t, formatNumber, formatPercent } = useT();
  const hydrated = useHydrated();
  const state = useActiveState();
  const progress = useProgress();
  const [size, setSize] = useState<number>(DEFAULT_DRILL_SIZE);

  // Counts depend on progress that is not loaded yet — a returning user with
  // real progress must never flash "0 due" while IndexedDB is still being read.
  if (!hydrated) return <DrillSkeleton loadingLabel={t('common.loading')} />;

  // `OnboardingGate` redirects state === null to /onboarding, but this screen
  // must not crash during the brief window before that lands.
  if (state === null) {
    return (
      <div className="p-4">
        <p className="text-fg-muted">{t('common.loading')}</p>
      </div>
    );
  }

  const now = Date.now();
  const deck = activeDeck(state);
  const seen = deck.filter((q) => (progress[q.id]?.seen ?? 0) > 0).length;
  const unseen = deck.length - seen;
  const due = dueForReview(deck, progress, now).length;
  const nemesis = buildNemesis(deck, progress, deck.length).length;
  const flagged = deck.filter((q) => progress[q.id]?.flagged === true).length;
  const categories = categoryStrength(deck, progress);

  return (
    <div className="mx-auto w-full max-w-screen-sm space-y-3 p-4">
      <header>
        <h1 className="text-2xl font-semibold text-fg">{t('drill.title')}</h1>
        <p className="mt-1 text-sm text-fg-muted">{t('drill.subtitle')}</p>
      </header>

      {/* 1 — Questions seen */}
      <section aria-labelledby="drill-seen" data-testid="drill-seen" className="rounded-2xl border border-line bg-surface-raised p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="drill-seen" className="text-sm font-medium text-fg">
            {t('drill.seen.title')}
          </h2>
          <p className="shrink-0 text-sm tabular-nums text-fg">
            {t('common.of', { current: formatNumber(seen), total: formatNumber(deck.length) })}
          </p>
        </div>
        <div
          role="progressbar"
          aria-labelledby="drill-seen"
          aria-valuemin={0}
          aria-valuemax={deck.length}
          aria-valuenow={seen}
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-accent/10"
        >
          <div className="h-full rounded-full bg-accent" style={{ inlineSize: `${deck.length > 0 ? (seen / deck.length) * 100 : 0}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-fg-muted">{t('drill.seen.unseen', { count: formatNumber(unseen) })}</p>
      </section>

      {/* 2 — Due for review */}
      <section aria-labelledby="drill-due" data-testid="scope-card-due" className="rounded-2xl border border-accent bg-accent/5 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="drill-due" className="text-base font-semibold text-fg">
              {t('drill.scope.due')}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">{t('drill.due.desc')}</p>
          </div>
          <p className="shrink-0 text-2xl font-semibold leading-none tabular-nums text-fg">{formatNumber(due)}</p>
        </div>
        {due > 0 ? (
          <Link
            to={drillHref('due', size)}
            className="mt-3 flex min-h-touch items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg"
          >
            {t('drill.due.start', { count: formatNumber(Math.min(due, size)) })}
          </Link>
        ) : (
          <div className="mt-3">
            <p className="text-sm text-fg-muted">{t(seen === 0 ? 'drill.empty' : 'drill.due.later')}</p>
            {seen === 0 ? (
              <Link to="/worlds" className="mt-1 inline-flex min-h-touch items-center text-sm font-medium text-accent">
                {t('nav.worlds')}
              </Link>
            ) : null}
          </div>
        )}
      </section>

      {/* 3 — Size */}
      <div className="flex items-center justify-between gap-3 px-1">
        <p id="drill-size" className="text-sm text-fg-muted">
          {t('drill.size.label')}
        </p>
        <div role="radiogroup" aria-labelledby="drill-size" className="flex rounded-xl border border-line bg-surface-raised p-0.5">
          {DRILL_SIZES.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={size === s}
              onClick={() => setSize(s)}
              className={`min-h-touch min-w-touch rounded-lg px-3 text-sm font-medium tabular-nums ${size === s ? 'bg-accent text-accent-fg' : 'text-fg-muted'}`}
            >
              {formatNumber(s)}
            </button>
          ))}
        </div>
      </div>

      {/* 4 — Sets */}
      <section aria-label={t('drill.sets.title')} className="rounded-2xl border border-line bg-surface-raised px-4 py-1">
        <ul className="divide-y divide-line">
          <SetRow
            testId="scope-card-new"
            to={drillHref('new', size)}
            title={t('drill.set.new')}
            detail={t('drill.set.new.desc')}
            count={unseen}
            icon={ICONS.new}
          />
          <SetRow
            testId="scope-card-nemesis"
            to={drillHref('nemesis', size)}
            title={t('drill.scope.nemesis')}
            detail={t(nemesis === 0 ? 'drill.set.nemesis.none' : 'drill.set.nemesis.desc')}
            count={nemesis}
            icon={ICONS.nemesis}
          />
          <SetRow
            testId="scope-card-flagged"
            to={drillHref('flagged', size)}
            title={t('drill.scope.flagged')}
            detail={t(flagged === 0 ? 'drill.set.flagged.none' : 'drill.set.flagged.desc')}
            count={flagged}
            icon={ICONS.flagged}
          />
          <SetRow
            testId="scope-card-all"
            to={drillHref('all', size)}
            title={t('drill.set.all')}
            detail={t('drill.set.all.desc')}
            count={deck.length}
            icon={ICONS.all}
          />
        </ul>
      </section>

      {/* 5 — By topic */}
      <section aria-labelledby="drill-topics" data-testid="scope-card-category" className="rounded-2xl border border-line bg-surface-raised px-4 pb-1 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="drill-topics" className="text-base font-semibold text-fg">
            {t('drill.scope.category')}
          </h2>
          <span className="shrink-0 text-xs text-fg-muted">{t('dash.categories.weakestFirst')}</span>
        </div>
        <ul className="mt-1 divide-y divide-line">
          {categories.map((cat) => {
            const label = t(`category.${cat.category}`);
            const seenHere = cat.total - cat.counts.new;
            return (
              <li key={cat.category} data-testid={`scope-category-${cat.category}`}>
                <Link to={drillHref('category', size, cat.category)} className="flex min-h-touch items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-fg">{label}</span>
                      <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                        {t('drill.count', { count: formatNumber(cat.total) })}
                      </span>
                    </span>
                    {/* Mastered is a subset of seen, so one track carries both:
                        solid for mastered, lighter for seen-not-yet-mastered. */}
                    <span
                      aria-hidden="true"
                      data-testid="topic-coverage"
                      className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-surface"
                    >
                      <span
                        data-part="mastered"
                        className={COVERAGE.mastered}
                        style={{ inlineSize: `${(cat.counts.mastered / cat.total) * 100}%` }}
                      />
                      <span
                        data-part="seen"
                        className={COVERAGE.seen}
                        style={{ inlineSize: `${((seenHere - cat.counts.mastered) / cat.total) * 100}%` }}
                      />
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-muted">
                      <CoverageFigure swatch={COVERAGE.seen} template={t('drill.topic.seen', { count: MARK })} value={formatNumber(seenHere)} />
                      <CoverageFigure
                        swatch={COVERAGE.mastered}
                        template={t('drill.topic.mastered', { count: MARK })}
                        value={formatNumber(cat.counts.mastered)}
                      />
                      <span className="ms-auto tabular-nums">{t('drill.topic.strength', { percent: formatPercent(cat.strength) })}</span>
                    </span>
                  </span>
                  <Chevron />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
