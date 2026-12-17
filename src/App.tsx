import { lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router-dom';
import { BASE_PATH, isNative } from '@/config/paths';
import { countView } from '@/lib/analytics';
import { I18nContext, I18nProvider, useT } from '@/i18n/useT';
import { detectUiLocale } from '@/i18n/index';
import { Layout } from '@/components/Layout';
import { StorageWarning, UpdatePrompt } from '@/components/AppBanners';
import { RouteError } from '@/components/RouteError';
import { onOtherTabWrite } from '@/lib/db/crossTab';
import { applyUpdateIfSafe } from '@/lib/pwaUpdate';
import { useAppStore, useHydrated, useNeedsOnboarding, useSettings } from '@/store';
import { shouldSyncInBackground, syncInBackground } from '@/lib/sync/driver';
import type { ThemeSetting } from '@/types';

const Dashboard = lazy(() => import('@/routes/Dashboard'));
const WorldMap = lazy(() => import('@/routes/WorldMap'));
const Session = lazy(() => import('@/routes/Session'));
const MockExam = lazy(() => import('@/routes/MockExam'));
const Review = lazy(() => import('@/routes/Review'));
const Settings = lazy(() => import('@/routes/Settings'));
const Onboarding = lazy(() => import('@/routes/Onboarding'));
const NotFound = lazy(() => import('@/routes/NotFound'));
const Legal = lazy(() => import('@/routes/Legal'));

function RouteFallback() {
  const { t } = useT();
  return <div className="p-6 text-center text-fg-muted">{t('common.loading')}</div>;
}

function withSuspense(node: ReactNode): ReactNode {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

/**
 * Gates the whole app behind first-run onboarding. Rendered *outside* Layout's
 * children so there is exactly one definition of "this user still needs the
 * wizard" (see `useNeedsOnboarding`) rather than a check in every screen.
 *
 * While `hydrated` is false we must render neither the app nor a redirect:
 * settings have not been read from IndexedDB yet, so a returning user would be
 * bounced into onboarding for a frame and lose their place.
 *
 * Exported for its test.
 */
export function OnboardingGate({ children }: { readonly children: ReactNode }): ReactNode {
  const hydrated = useHydrated();
  const needsOnboarding = useNeedsOnboarding();
  const { pathname, search, hash } = useLocation();
  if (!hydrated) return <RouteFallback />;
  // The address asked for (a deep link such as /mock) rides along, so the
  // wizard can finish there instead of dropping it.
  if (needsOnboarding) return <Navigate to="/onboarding" replace state={{ from: `${pathname}${search}${hash}` }} />;
  return children;
}

const router = createBrowserRouter(
  [
    {
      // Onboarding deliberately sits outside Layout: no bottom nav, no chrome,
      // nothing to tap away from the one thing the user has to do first.
      path: '/onboarding',
      element: withSuspense(<Onboarding />),
      errorElement: <RouteError />,
    },
    {
      path: '/',
      element: (
        <OnboardingGate>
          <Layout />
        </OnboardingGate>
      ),
      // Without this, a render error or a lazy chunk that fails to load (an old
      // page asking for the previous deploy's file names) shows React Router's
      // English developer page to every user.
      errorElement: <RouteError />,
      children: [
        { index: true, element: withSuspense(<Dashboard />) },
        { path: 'worlds', element: withSuspense(<WorldMap />) },
        { path: 'level/:levelId', element: withSuspense(<Session />) },
        // The old Drill tab now lives in Learn; keep its URL working for
        // bookmarks. `/drill/run` is the session itself, driven by search params.
        { path: 'drill', element: <Navigate to={{ pathname: '/worlds', hash: '#practice' }} replace /> },
        { path: 'drill/run', element: withSuspense(<Session />) },
        { path: 'mock', element: withSuspense(<MockExam />) },
        { path: 'review/:mockId', element: withSuspense(<Review />) },
        { path: 'settings', element: withSuspense(<Settings />) },
        { path: 'legal', element: withSuspense(<Legal />) },
        { path: '*', element: withSuspense(<NotFound />) },
      ],
    },
  ],
  { basename: BASE_PATH },
);

// A deployed update waits for the user to leave the screen they are studying
// on; arriving anywhere else is the moment to load it. See `lib/pwaUpdate.ts`.
let lastPathname = router.state.location.pathname;
router.subscribe((state) => {
  const { pathname } = state.location;
  if (pathname === lastPathname) return;
  lastPathname = pathname;
  applyUpdateIfSafe(pathname);
  countView(pathname, analyticsEnv());
});

// Anonymous visit counts, live site only; see `lib/analytics.ts` for exactly what is sent.
function analyticsEnv() {
  return {
    production: import.meta.env.PROD,
    native: isNative,
    hostname: window.location.hostname,
    doNotTrack: navigator.doNotTrack,
    globalPrivacyControl: (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl,
  };
}
countView(router.state.location.pathname, analyticsEnv());

/** Router-relative pathname, live. For chrome rendered outside the route tree. */
function useRouterPathname(): string {
  const [pathname, setPathname] = useState(router.state.location.pathname);
  useEffect(() => router.subscribe((state) => setPathname(state.location.pathname)), []);
  return pathname;
}

/**
 * Resolves the `theme` setting (`light|dark|system`) to a `.dark` class on
 * `<html>`. `system` tracks `prefers-color-scheme` live.
 */
function useThemeClass(theme: ThemeSetting): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const isDark = theme === 'dark' || (theme === 'system' && media.matches);
      root.classList.toggle('dark', isDark);
    };

    apply();
    if (theme === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);
}

/**
 * Pushes the persisted `uiLocale` into the i18n provider. The provider owns the
 * loaded message table (and `<html lang|dir>`); the store owns what the user
 * chose. This is the one place the two are joined, so changing the language in
 * Settings takes effect immediately with no reload and no save button.
 */
function LocaleSync(): null {
  const { uiLocale } = useSettings();
  const ctx = useContext(I18nContext);
  const setUiLocale = ctx?.setUiLocale;
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated || !setUiLocale) return;
    setUiLocale(uiLocale);
  }, [hydrated, uiLocale, setUiLocale]);
  return null;
}

function ThemeSync(): null {
  const { theme } = useSettings();
  useThemeClass(theme);
  return null;
}

/**
 * Drives sync from the app shell rather than from the Settings screen, so
 * progress made on another device shows up wherever the user happens to be, and
 * the outbox drains without them having to go looking for a button.
 *
 * Three triggers, all cheap no-ops when sync is unconfigured or signed out:
 * page load (after hydration, so the local document is the one we merge into),
 * regaining connectivity, and the tab becoming visible again — which on mobile
 * is what "opening the app" actually fires.
 *
 * Never blocks or surfaces errors: this is background work. `SyncStatusCard`
 * owns the visible status and the manual retry.
 */
function BackgroundSync(): null {
  const hydrated = useHydrated();

  useEffect(() => {
    if (!hydrated) return undefined;

    // Only once there is reason to think someone is signed in: answering
    // "nobody" otherwise costs the whole Firebase SDK on every page load.
    // Re-asked on each trigger until it says yes, so a sign-in in Settings
    // starts the background triggers without a reload.
    let enabled = false;
    let live = true;
    const run = async () => {
      if (!enabled) enabled = await shouldSyncInBackground();
      if (enabled && live) void syncInBackground();
    };

    void run();

    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    const onOnline = () => void run();

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hydrated]);

  return null;
}

/**
 * Re-reads IndexedDB when another tab of the app writes to it, so two open
 * windows do not show (and schedule from) different progress.
 */
function CrossTabSync(): null {
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated) return undefined;
    return onOtherTabWrite(() => {
      if (useAppStore.getState().persistence !== 'unavailable') void useAppStore.getState().reloadFromDb();
    });
  }, [hydrated]);
  return null;
}

function Banners(): ReactNode {
  const pathname = useRouterPathname();
  return (
    <>
      <StorageWarning />
      <UpdatePrompt pathname={pathname} />
    </>
  );
}

export default function App() {
  // One hydrate() call for the whole app: it is idempotent, so a double-invoked
  // StrictMode effect is harmless.
  useEffect(() => {
    void useAppStore.getState().hydrate();
  }, []);

  return (
    // Before hydration finishes we show the browser's preferred language rather
    // than a hardcoded default, so first paint is usually already right.
    <I18nProvider initialLocale={detectUiLocale()}>
      <LocaleSync />
      <ThemeSync />
      <BackgroundSync />
      <CrossTabSync />
      <Banners />
      <RouterProvider router={router} />
    </I18nProvider>
  );
}
