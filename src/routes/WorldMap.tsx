// Learn: the one screen to study from.
//
//   1. Due for review — only when something is due, because then it comes first
//      (the same order as the dashboard's next action).
//   2. The open world — by default the one holding the recommended level — as
//      a grouped list of its levels, then every other world as one row under
//      "Other topics"; tapping one opens it instead.
//   3. Practise: every question set in one list — weakest first, missed last
//      time, nemesis, flagged, not tried yet.
//   Above all of it: the questions-per-session size, as one row with a
//   segmented control. It is remembered on this device (see `useDrillSize`) and
//   used by every practice link on the screen, which is why it sits at the top
//   rather than inside one group. The open world lives in the history entry's
//   state, so Back from a level or a drill lands on the same view. A hash
//   (`#missed`, `#new`, `#flagged`; the old `/drill` URL sends `#practice`)
//   scrolls to that row.
//
// This replaced a separate Drill tab, whose topic list used upstream categories
// that did not match the worlds of the same name.
//
// On a 37-level map, "where do I go now" is the question this screen must
// answer instantly — see `recommendedLevelId` below, which is the one thing
// computed here rather than inside `WorldCard`/`LevelTile`, because it needs
// the *whole* curriculum's play order (`allLevels`, `nextLevel`), not just one
// world's.

import { useEffect, type ReactNode } from 'react';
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
  const { t } = useT();
  const hydrated = useHydrated();
  const state = useActiveState();
  const progress = useProgress();
  const sessions = useSessions();
  const [size, setSize] = useDrillSize();
  const location = useLocation();
  const navigate = useNavigate();
  const anchor = anchorOfHash(location.hash);
  // Which world is open lives in the history entry, so Back from a level lands
  // on the same one. `null` = all closed; absent = the default (the next level's).
  const chosenWorld = (location.state as { world?: unknown } | null)?.world;
  const toggleWorld = (id: string): void => {
    navigate({ hash: location.hash }, { replace: true, state: { world: id === open ? null : id } });
  };
  // A link to one set (the dashboard's "Missed" and "Not tried") lands on it.
  useEffect(() => {
    if (!hydrated || anchor === null) return;
    document.getElementById(anchor)?.scrollIntoView?.({ block: 'center' });
  }, [hydrated, anchor]);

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
  const missed = missedIds.length;
  const nemesis = nemesisIds.length;
  const flagged = flaggedIds.length;

  const newCount = deck.filter((q) => masteryOf(progress[q.id]) === 'new').length;
  const seen = deck.filter((q) => (progress[q.id]?.seen ?? 0) > 0).length;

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

      <Group testId="size">
        <SizeRow size={size} onChange={setSize} />
      </Group>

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

      <Group title={t('learn.practise')} testId="practise" id="practise">
        <SetRow
          testId="set-all"
          to={drillHref('all', size)}
          title={t('drill.set.all')}
          detail={t('drill.set.all.desc')}
          count={deck.length}
          icon={SET_ICONS.all}
        />
        <SetRow
          testId="set-missed"
          id="missed"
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
          id="flagged"
          to={drillHref('flagged', size)}
          title={t('drill.scope.flagged')}
          detail={t(flagged === 0 ? 'drill.set.flagged.none' : 'drill.set.flagged.desc')}
          count={flagged}
          icon={SET_ICONS.flagged}
        />
        <SetRow
          testId="set-new"
          id="new"
          to={drillHref('new', size)}
          title={t('drill.set.new')}
          detail={t(newCount === 0 ? 'drill.set.new.none' : 'drill.set.new.desc')}
          count={newCount}
          icon={SET_ICONS.new}
        />
      </Group>
    </PageColumn>
  );
}

/** The row a hash points at, or `null`. The old `/drill` URL sends `#practice`. */
function anchorOfHash(hash: string): string | null {
  const key = hash.replace(/^#/, '');
  if (key === 'practice') return 'practise';
  return ['missed', 'flagged', 'new'].includes(key) ? key : null;
}

/** An iOS-style grouped list: an optional small caps title over a white block. */
function Group({
  title,
  testId,
  id,
  children,
}: {
  readonly title?: string;
  readonly testId?: string;
  readonly id?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section data-testid={testId} id={id}>
      {title !== undefined ? (
        <h2 className="px-4 pb-1.5 text-[13px] uppercase tracking-wide text-fg-muted">{title}</h2>
      ) : null}
      <ul className="divide-y divide-line rounded-xl bg-surface-raised px-4">{children}</ul>
    </section>
  );
}
