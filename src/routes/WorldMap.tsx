// Learn: the one screen to study from.
//
//   1. Due for review — only when something is due, because then it comes first
//      (the same order as the dashboard's next action).
//   2. The world path — worlds, each expanding to its levels, plus a
//      "Practise this world" drill per world.
//   3. Practise weak spots — collapsed: missed, nemesis, flagged, mixed, and the
//      questions-per-drill size used by every practice link on the screen.
//
// This replaced a separate Drill tab, whose topic list used upstream categories
// that did not match the worlds of the same name.
//
// On a 37-level map, "where do I go now" is the question this screen must
// answer instantly — see `recommendedLevelId` below, which is the one thing
// computed here rather than inside `WorldCard`/`LevelTile`, because it needs
// the *whole* curriculum's play order (`allLevels`, `nextLevel`), not just one
// world's.

import { useState, type SyntheticEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { worldsOf } from '@/lib/curriculum';
import { activeDeck } from '@/lib/deck';
import { masteryOf } from '@/lib/mastery';
import { buildNemesis, DEFAULT_DRILL_SIZE, dueForReview } from '@/lib/scheduler';
import { SET_ICONS, SetRow, SizePicker, drillHref } from '@/components/practice';
import { levelProgress } from '@/lib/nextStep';
import { useActiveState, useHydrated, useProgress, useSessions } from '@/store';
import { useT } from '@/i18n/useT';
import { WorldCard } from '@/components/WorldCard';
import { ReviewAction } from '@/components/PrimaryAction';

/** The most recent finished session's answers for `levelId`, or `undefined`. */
function WorldMapSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-surface-raised" />
      ))}
    </div>
  );
}

export default function WorldMap() {
  const { t } = useT();
  const hydrated = useHydrated();
  const state = useActiveState();
  const progress = useProgress();
  const sessions = useSessions();
  const [size, setSize] = useState<number>(DEFAULT_DRILL_SIZE);
  // Arriving from the old `/drill` URL lands here with `#practice`: open it.
  const location = useLocation();
  const [practiceOpen, setPracticeOpen] = useState(location.hash === '#practice');

  // While IndexedDB is still loading we must not render an all-empty map —
  // that would look wrong (and be wrong) for a returning user with progress.
  if (!hydrated) {
    return (
      <div className="p-4">
        <h1 className="text-2xl font-semibold text-fg">{t('worlds.title')}</h1>
        <div className="mt-4">
          <WorldMapSkeleton />
        </div>
      </div>
    );
  }

  // `useActiveState` can be `null` in principle; `App.tsx`'s onboarding gate
  // redirects before this route is ever reached in that case, but guard
  // anyway rather than crash on a state that has no curriculum.
  if (state === null) {
    return (
      <div className="p-4">
        <h1 className="text-2xl font-semibold text-fg">{t('worlds.title')}</h1>
        <p className="mt-2 text-fg-muted">{t('common.loading')}</p>
      </div>
    );
  }

  const worlds = worldsOf(state);
  const { clearedCount, totalLevels, recommended } = levelProgress(state, progress, sessions);
  const recommendedLevelId = recommended?.id ?? null;

  const deck = activeDeck(state);
  const due = dueForReview(deck, progress, Date.now()).length;
  const missedIds = deck.filter((q) => masteryOf(progress[q.id]) === 'learning').map((q) => q.id);
  const nemesisIds = buildNemesis(deck, progress, deck.length).map((q) => q.id);
  const flaggedIds = deck.filter((q) => progress[q.id]?.flagged === true).map((q) => q.id);
  const missed = missedIds.length;
  const nemesis = nemesisIds.length;
  const flagged = flaggedIds.length;
  // Each question once: one can be missed, a nemesis and flagged at the same time.
  const weakSpots = new Set([...missedIds, ...nemesisIds, ...flaggedIds]).size;

  return (
    <div className="space-y-4 p-4">
      <header>
        <h1 className="text-2xl font-semibold text-fg">{t('worlds.title')}</h1>
        <p className="mt-1 text-fg-muted">
          <span className="whitespace-nowrap">{t('worlds.subtitle', { cleared: clearedCount, total: totalLevels })}</span>
          {' · '}
          <span className="whitespace-nowrap" data-testid="learn-seen">
            {t('learn.seen', {
              count: deck.filter((q) => (progress[q.id]?.seen ?? 0) > 0).length,
              total: deck.length,
            })}
          </span>
        </p>
      </header>

      {/* The same action, label and drill size as the dashboard's. */}
      <ReviewAction due={due} />

      <ul className="space-y-3">
        {worlds.map((world) => (
          <li key={world.id}>
            <WorldCard
              world={world}
              progress={progress}
              sessions={sessions}
              recommendedLevelId={recommendedLevelId}
              practiceHref={drillHref('world', size, { world: world.id })}
              practiceNewHref={drillHref('new', size, { world: world.id })}
            />
          </li>
        ))}
      </ul>

      {/* Collapsed: these are small, targeted sets, not the main way through. */}
      <details
        id="practice"
        data-testid="weak-spots"
        open={practiceOpen}
        onToggle={(event: SyntheticEvent<HTMLDetailsElement>) => setPracticeOpen(event.currentTarget.open)}
        className="rounded-2xl border border-line bg-surface-raised px-4 py-1">
        <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="text-base font-semibold text-fg">{t('learn.practice.title')}</span>
          <span className="shrink-0 text-sm tabular-nums text-fg-muted">
            {t('worlds.levelCount', { count: weakSpots })}
          </span>
        </summary>
        <div className="pb-2">
          <SizePicker size={size} onChange={setSize} />
          <ul className="mt-1 divide-y divide-line">
            <SetRow
              testId="set-missed"
              to={drillHref('missed', size)}
              title={t('drill.set.missed')}
              detail={t(missed === 0 ? 'drill.set.missed.none' : 'drill.set.missed.desc')}
              count={missed}
              icon={SET_ICONS.missed}
            />
            <SetRow
              testId="set-nemesis"
              to={drillHref('nemesis', size)}
              title={t('drill.scope.nemesis')}
              detail={t(nemesis === 0 ? 'drill.set.nemesis.none' : 'drill.set.nemesis.desc')}
              count={nemesis}
              icon={SET_ICONS.nemesis}
            />
            <SetRow
              testId="set-flagged"
              to={drillHref('flagged', size)}
              title={t('drill.scope.flagged')}
              detail={t(flagged === 0 ? 'drill.set.flagged.none' : 'drill.set.flagged.desc')}
              count={flagged}
              icon={SET_ICONS.flagged}
            />
          </ul>
          {/* The header counts each question once; the rows above can share questions. */}
          {missed + nemesis + flagged > weakSpots ? (
            <p className="pb-1 text-xs text-fg-muted" data-testid="weak-spots-overlap">
              {t('learn.practice.overlap')}
            </p>
          ) : null}
          {/* Not a weak spot: the whole deck, weakest first. */}
          <ul className="border-t border-line">
            <SetRow
              testId="set-all"
              to={drillHref('all', size)}
              title={t('drill.set.all')}
              detail={t('drill.set.all.desc')}
              count={deck.length}
              icon={SET_ICONS.all}
            />
          </ul>
        </div>
      </details>
    </div>
  );
}
