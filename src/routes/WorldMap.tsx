// Learn: the one screen to study from.
//
//   1. Due for review — only when something is due, because then it comes first
//      (the same order as the dashboard's next action).
//   2. The world path — worlds, each expanding to its levels, plus a
//      "Practise this world" drill per world.
//   Above both: tabs (Topics, Missed, Flagged, New) and the questions-per-drill
//   size used by every practice link. The tab lives in the URL hash, so Back
//   from a drill lands on the same tab.
//
// This replaced a separate Drill tab, whose topic list used upstream categories
// that did not match the worlds of the same name.
//
// On a 37-level map, "where do I go now" is the question this screen must
// answer instantly — see `recommendedLevelId` below, which is the one thing
// computed here rather than inside `WorldCard`/`LevelTile`, because it needs
// the *whole* curriculum's play order (`allLevels`, `nextLevel`), not just one
// world's.

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
  // The tab is the URL hash; the old `/drill` URL arrives with `#practice`.
  const location = useLocation();
  const navigate = useNavigate();
  const view = viewOfHash(location.hash);
  const setView = (next: LearnView): void => {
    navigate({ hash: next === 'topics' ? '' : next }, { replace: true });
  };
  const tabRefs = useRef<Record<LearnView, HTMLButtonElement | null>>({ topics: null, missed: null, flagged: null, new: null });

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
  // The tab counts both of its rows, each question once.
  const missedTab = new Set([...missedIds, ...nemesisIds]).size;
  const missed = missedIds.length;
  const nemesis = nemesisIds.length;
  const flagged = flaggedIds.length;

  const newCount = deck.filter((q) => masteryOf(progress[q.id]) === 'new').length;
  const seen = deck.filter((q) => (progress[q.id]?.seen ?? 0) > 0).length;

  const tabs: readonly { readonly id: LearnView; readonly label: string; readonly count?: number }[] = [
    { id: 'topics', label: t('learn.tab.topics') },
    { id: 'missed', label: t('learn.tab.missed'), count: missedTab },
    { id: 'flagged', label: t('learn.tab.flagged'), count: flagged },
    { id: 'new', label: t('learn.tab.new'), count: newCount },
  ];

  // The tab pattern: one Tab stop, arrows move between tabs (mirrored in RTL).
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const at = VIEWS.indexOf(view);
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? VIEWS.length - 1 : step === undefined ? null : (at + step + VIEWS.length) % VIEWS.length;
    if (next === null) return;
    event.preventDefault();
    const id = VIEWS[next]!;
    setView(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <div className="space-y-5 px-4 pb-4 pt-5">
      <header>
        <h1 className="text-[34px] font-bold leading-tight text-fg">{t('worlds.title')}</h1>
        <p className="text-[15px] text-fg-muted">
          <span className="whitespace-nowrap">{t('worlds.subtitle', { cleared: clearedCount, total: totalLevels })}</span>
          {' · '}
          <span className="whitespace-nowrap" data-testid="learn-seen">
            {t('learn.seen', { count: seen, total: deck.length })}
          </span>
        </p>
      </header>

      {/* One view at a time: the topic path, or one of the weak-spot sets. */}
      <div role="tablist" aria-label={t('learn.tabs')} className="flex rounded-[10px] bg-line p-0.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`learn-tab-${tab.id}`}
            aria-selected={view === tab.id}
            aria-controls="learn-panel"
            tabIndex={view === tab.id ? 0 : -1}
            onClick={() => setView(tab.id)}
            onKeyDown={onTabKey}
            className={[
              'flex min-h-touch min-w-0 flex-1 flex-col items-center justify-center rounded-lg px-1 py-1 leading-tight transition-colors',
              view === tab.id ? 'bg-surface-raised font-semibold text-fg shadow-sm' : 'font-medium text-fg',
            ].join(' ')}
          >
            <span className="max-w-full truncate text-[13px]">{tab.label}</span>
            {/* The count on its own line, so a long word and three digits never wrap. */}
            {tab.count !== undefined ? (
              <span className="text-[11px] font-normal tabular-nums text-fg-muted"> {tab.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Shared by every practice link on every tab, so it sits above them all. */}
      <SizePicker size={size} onChange={setSize} />

      <div id="learn-panel" role="tabpanel" aria-labelledby={`learn-tab-${view}`} className="space-y-5">
        {view === 'topics' ? (
          <>
            {/* The same action, label and drill size as the dashboard's. */}
            <ReviewAction due={due} />

            <ul className="space-y-4">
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

            <Group title={t('learn.everything')}>
              <SetRow
                testId="set-all"
                to={drillHref('all', size)}
                title={t('drill.set.all')}
                detail={t('drill.set.all.desc')}
                count={deck.length}
                icon={SET_ICONS.all}
              />
            </Group>
          </>
        ) : (
          <Group testId="weak-spots">
            {view === 'missed' ? (
              <>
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
              </>
            ) : view === 'flagged' ? (
              <SetRow
                testId="set-flagged"
                to={drillHref('flagged', size)}
                title={t('drill.scope.flagged')}
                detail={t(flagged === 0 ? 'drill.set.flagged.none' : 'drill.set.flagged.desc')}
                count={flagged}
                icon={SET_ICONS.flagged}
              />
            ) : (
              <SetRow
                testId="set-new"
                to={drillHref('new', size)}
                title={t('drill.set.new')}
                detail={t(newCount === 0 ? 'drill.set.new.none' : 'drill.set.new.desc')}
                count={newCount}
                icon={SET_ICONS.new}
              />
            )}
          </Group>
        )}
      </div>
    </div>
  );
}

type LearnView = 'topics' | 'missed' | 'flagged' | 'new';
const VIEWS: readonly LearnView[] = ['topics', 'missed', 'flagged', 'new'];

function viewOfHash(hash: string): LearnView {
  const key = hash.replace(/^#/, '');
  if (key === 'practice') return 'missed';
  return (VIEWS as readonly string[]).includes(key) ? (key as LearnView) : 'topics';
}

/** An iOS-style grouped list: an optional small caps title over a white block. */
function Group({
  title,
  testId,
  children,
}: {
  readonly title?: string;
  readonly testId?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section data-testid={testId}>
      {title !== undefined ? (
        <h2 className="px-4 pb-1.5 text-[13px] uppercase tracking-wide text-fg-muted">{title}</h2>
      ) : null}
      <ul className="divide-y divide-line rounded-xl bg-surface-raised px-4">{children}</ul>
    </section>
  );
}
