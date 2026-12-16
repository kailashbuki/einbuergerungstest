// Learn: the one screen to study from.
//
//   1. Due for review — only when something is due, because then it comes first
//      (the same order as the dashboard's next action).
//   2. The open world — by default the one holding the recommended level — as
//      a grouped list of its levels, then every other world as one row under
//      "Other topics"; tapping one opens it instead.
//   3. Practise: the questions-per-drill size, as one row with a segmented
//      control, over the whole-deck drill. The size is remembered on this
//      device (see `useDrillSize`) and used by every practice link on every
//      tab, so it needs no control of its own anywhere else.
//   Above all of it: tabs (Topics, Missed, Flagged, New). The tab lives in the
//   URL hash and the open world in the history entry's state, so Back from a
//   level or a drill lands on the same view.
//
// This replaced a separate Drill tab, whose topic list used upstream categories
// that did not match the worlds of the same name.
//
// On a 37-level map, "where do I go now" is the question this screen must
// answer instantly — see `recommendedLevelId` below, which is the one thing
// computed here rather than inside `WorldCard`/`LevelTile`, because it needs
// the *whole* curriculum's play order (`allLevels`, `nextLevel`), not just one
// world's.

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { worldsOf } from '@/lib/curriculum';
import { activeDeck } from '@/lib/deck';
import { masteryOf } from '@/lib/mastery';
import { buildNemesis, dueForReview } from '@/lib/scheduler';
import { SET_ICONS, SetRow, SizeRow, drillHref, useDrillSize } from '@/components/practice';
import { PageColumn, PageTitle } from '@/components/ui/Page';
import { levelProgress } from '@/lib/nextStep';
import { useActiveState, useHydrated, useProgress, useSessions } from '@/store';
import { useT } from '@/i18n/useT';
import { summarizeWorld, WorldItem } from '@/components/WorldCard';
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
  const { t, formatNumber } = useT();
  const hydrated = useHydrated();
  const state = useActiveState();
  const progress = useProgress();
  const sessions = useSessions();
  const [size, setSize] = useDrillSize();
  // The tab is the URL hash; the old `/drill` URL arrives with `#practice`.
  const location = useLocation();
  const navigate = useNavigate();
  const view = viewOfHash(location.hash);
  const setView = (next: LearnView): void => {
    navigate({ hash: next === 'topics' ? '' : next }, { replace: true, state: location.state });
  };
  // Which world is open lives in the history entry, so Back from a level lands
  // on the same one. `null` = all closed; absent = the default (the next level's).
  const chosenWorld = (location.state as { world?: unknown } | null)?.world;
  const toggleWorld = (id: string): void => {
    navigate({ hash: location.hash }, { replace: true, state: { world: id === open ? null : id } });
  };
  const tabRefs = useRef<Record<LearnView, HTMLButtonElement | null>>({
    topics: null,
    missed: null,
    flagged: null,
    new: null,
  });

  // While IndexedDB is still loading we must not render an all-empty map —
  // that would look wrong (and be wrong) for a returning user with progress.
  if (!hydrated) {
    return (
      <PageColumn className="space-y-5">
        <PageTitle title={t('worlds.title')} />
        <WorldMapSkeleton />
      </PageColumn>
    );
  }

  // `useActiveState` can be `null` in principle; `App.tsx`'s onboarding gate
  // redirects before this route is ever reached in that case, but guard
  // anyway rather than crash on a state that has no curriculum.
  if (state === null) {
    return (
      <PageColumn>
        <PageTitle title={t('worlds.title')} subtitle={t('common.loading')} />
      </PageColumn>
    );
  }

  const worlds = worldsOf(state);
  const { clearedCount, totalLevels, recommended } = levelProgress(state, progress, sessions);
  const recommendedLevelId = recommended?.id ?? null;
  const defaultOpen =
    worlds.find((w) => w.levels.some((level) => level.id === recommendedLevelId))?.id ?? worlds[0]?.id ?? null;
  const open: string | null =
    chosenWorld === null
      ? null
      : typeof chosenWorld === 'string' && worlds.some((w) => w.id === chosenWorld)
        ? chosenWorld
        : defaultOpen;

  const deck = activeDeck(state);
  const due = dueForReview(deck, progress, Date.now()).length;
  const missedIds = deck.filter((q) => masteryOf(progress[q.id]) === 'learning').map((q) => q.id);
  const nemesisIds = buildNemesis(deck, progress, deck.length).map((q) => q.id);
  const flaggedIds = deck.filter((q) => progress[q.id]?.flagged === true).map((q) => q.id);
  // The tab counts both of its rows, each question once. Nemesis only holds
  // questions still missed, so this is the Missed count the dashboard links here with.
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
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? VIEWS.length - 1
          : step === undefined
            ? null
            : (at + step + VIEWS.length) % VIEWS.length;
    if (next === null) return;
    event.preventDefault();
    const id = VIEWS[next]!;
    setView(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <PageColumn className="space-y-5">
      <PageTitle
        title={t('worlds.title')}
        subtitle={
          <>
            <span className="whitespace-nowrap">
              {t('worlds.subtitle', { cleared: clearedCount, total: totalLevels, count: totalLevels })}
            </span>{' '}
            <span className="whitespace-nowrap" data-testid="learn-seen">
              {'· '}
              {t('learn.seen', { count: seen, total: deck.length })}
            </span>
          </>
        }
      />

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
              'flex min-h-touch min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 text-[13px] leading-tight transition-colors',
              view === tab.id ? 'bg-surface-raised font-semibold text-fg shadow-sm' : 'font-medium text-fg',
            ].join(' ')}
          >
            <span className="min-w-0 truncate">{tab.label}</span>
            {tab.count !== undefined ? (
              <span className={`tabular-nums ${view === tab.id ? 'text-fg' : 'font-normal text-fg-muted'}`}>
                {' '}
                {formatNumber(tab.count)}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div id="learn-panel" role="tabpanel" aria-labelledby={`learn-tab-${view}`} className="space-y-5">
        {view === 'topics' ? (
          <>
            {/* The same action, label and drill size as the dashboard's. */}
            <ReviewAction due={due} />

            <Group testId="topics">
              {worlds.map((world) => (
                <WorldItem
                  key={world.id}
                  world={world}
                  summary={summarizeWorld(world, progress, sessions)}
                  progress={progress}
                  recommendedLevelId={recommendedLevelId}
                  expanded={world.id === open}
                  onToggle={() => toggleWorld(world.id)}
                  practiceHref={drillHref('world', size, { world: world.id })}
                  practiceNewHref={drillHref('new', size, { world: world.id })}
                />
              ))}
            </Group>

            {/* The one place to choose the size; every practice link on every tab uses it. */}
            <Group title={t('learn.everything')} testId="practise">
              <SizeRow size={size} onChange={setSize} />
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
    </PageColumn>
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
