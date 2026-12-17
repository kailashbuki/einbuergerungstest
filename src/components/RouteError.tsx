import { useEffect, type ReactNode } from 'react';
import { useRouteError } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { CrashScreen, errorReportHref } from './ui/ErrorBoundary';
import { useReportLabels } from './ReportAction';

/** sessionStorage key holding when we last reloaded to recover a missing chunk. */
export const CHUNK_RELOAD_KEY = 'ebt.chunkReloadAt';

/** A second chunk failure within this window means reloading did not help. */
const CHUNK_RELOAD_WINDOW_MS = 30_000;

/**
 * True for the errors a browser raises when a lazy route's JavaScript cannot be
 * fetched — almost always because a new build was deployed and this page still
 * asks for the old build's file names. The messages differ per engine.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'ChunkLoadError') return true;
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(
    error.message,
  );
}

/**
 * Reload once to pick up the new build. Guarded through sessionStorage so a
 * chunk that is missing for some other reason (offline, a broken deploy)
 * cannot put the tab into a reload loop: the second failure in a row shows the
 * error screen instead.
 *
 * @returns true when a reload was started.
 */
export function reloadOnceForChunkError(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeSessionStorage(),
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  if (storage === null) return false;
  try {
    const last = Number(storage.getItem(CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_WINDOW_MS) return false;
    storage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The router's `errorElement`. Without one, React Router renders its own
 * English developer page ("Hey developer 👋") for any render error or failed
 * lazy import — to every user, in every language.
 */
export function RouteError(): ReactNode {
  const error = useRouteError();
  const { t, uiLocale } = useT();
  const labels = useReportLabels();
  const chunk = isChunkLoadError(error);

  useEffect(() => {
    if (chunk) reloadOnceForChunkError();
    else console.error('[RouteError] a route failed to render', error);
  }, [chunk, error]);

  return (
    <CrashScreen
      title={t('err.title')}
      message={t('err.generic')}
      reloadLabel={t('err.reload')}
      onReload={() => window.location.reload()}
      report={{
        label: t('about.report'),
        labels,
        href: errorReportHref(t('err.report.subject'), t('err.report.prompt'), error, uiLocale),
      }}
    />
  );
}
