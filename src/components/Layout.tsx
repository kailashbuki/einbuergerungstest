import { useEffect, useRef, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { modalIsOpen } from './ui/modal';
import { useDocumentTitle } from './useDocumentTitle';
import { DashboardIcon, LearnIcon, MockExamIcon, SettingsIcon } from './ui/Icons';
import { PAGE_COLUMN } from './ui/Page';

interface NavItem {
  readonly to: string;
  readonly labelKey: string;
  readonly icon: (props: { className?: string }) => ReactNode;
  /** Other paths that belong to this tab. */
  readonly also: readonly string[];
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: DashboardIcon, also: [] },
  // A level or a drill is part of Learn, so the pill still says where you are.
  { to: '/worlds', labelKey: 'nav.worlds', icon: LearnIcon, also: ['/level/', '/drill/'] },
  { to: '/mock', labelKey: 'nav.mock', icon: MockExamIcon, also: ['/review/'] },
];

/**
 * The `document.title` key for a path, or `null` for the screens that title
 * themselves (a level or drill is named after what it is).
 */
export function routeTitleKey(pathname: string): string | null {
  if (pathname.startsWith('/level/') || pathname === '/drill/run') return null;
  if (pathname === '/') return 'nav.dashboard';
  if (pathname === '/worlds' || pathname === '/drill') return 'nav.worlds';
  if (pathname === '/mock') return 'nav.mock';
  if (pathname.startsWith('/review/')) return 'mock.review.title';
  if (pathname === '/settings') return 'nav.settings';
  return 'err.notFound.title';
}

/**
 * After a route change, focus moves to the new page's <h1>, the way a page load
 * starts a screen reader at the top: otherwise focus stays on the nav link that
 * was pressed and nothing says the page changed. Not on first load (the browser
 * and the skip link handle that), not to a #hash target, not out of a dialog,
 * and not when the new page has already put focus somewhere of its own. The
 * route is lazy, so the heading is waited for, for up to about a second.
 */
function useFocusHeadingOnNavigate(pathname: string, hash: string): void {
  const first = useRef(true);
  // Read when the path changes; a hash-only change (Learn's tabs) is not a new page.
  const hashRef = useRef(hash);
  hashRef.current = hash;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    if (hashRef.current.length > 1) return undefined;
    let frame = 0;
    let tries = 0;
    const attempt = (): void => {
      const main = document.getElementById('main-content');
      if (main === null || modalIsOpen()) return;
      const active = document.activeElement;
      if (active !== null && active !== document.body && active !== main && main.contains(active)) return;
      const heading = main.querySelector('h1');
      if (heading !== null) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        return;
      }
      tries += 1;
      if (tries < 60) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
}

/**
 * App shell. There is no app bar: each tab screen's large title is its header,
 * as in the Teal mock, and Settings is a gear in that title row (drawn here, at
 * the end of the shared page column, so every tab screen has it without each
 * one wiring it up). Then the page and the bottom nav, sized for thumbs.
 * Logical CSS properties (ps/pe/ms/me, start/end) throughout, so it mirrors
 * under `dir="rtl"` without any hand-written RTL overrides.
 */
export function Layout() {
  const { t } = useT();
  const { pathname, hash } = useLocation();
  const titleKey = routeTitleKey(pathname);
  useDocumentTitle(titleKey === null ? null : t(titleKey));
  useFocusHeadingOnNavigate(pathname, hash);
  const active = (to: string, also: readonly string[]): boolean =>
    (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)) ||
    also.some((p) => pathname.startsWith(p));
  // A level or drill brings its own bar (back to Learn, title, flag), so the
  // gear steps aside there and the question gets the room; on Settings itself
  // it would lead nowhere.
  const sessionScreen = pathname.startsWith('/level/') || pathname === '/drill/run';
  const showGear = !sessionScreen && pathname !== '/settings';

  return (
    <div className="relative flex min-h-screen flex-col bg-surface text-fg">
      <a href="#main-content" className="skip-link">
        {t('nav.skipToContent')}
      </a>

      {showGear ? (
        // In the large title's row, at the end of the same column; it scrolls
        // away with the title. Before `main` in the tab order, so the skip
        // link skips it.
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
          <div className={`${PAGE_COLUMN} flex justify-end pt-5`}>
            {/* A real link (not a button posing as one). */}
            <Link
              to="/settings"
              aria-label={t('nav.settings')}
              data-testid="settings-link"
              className="pointer-events-auto -me-2 inline-flex min-h-touch min-w-touch items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-raised hover:text-fg"
            >
              <SettingsIcon className="h-6 w-6" />
            </Link>
          </div>
        </div>
      ) : null}

      <main id="main-content" tabIndex={-1} className="flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>

      {/* A floating pill of three equal, fixed slots, icon over name, so no tab
          moves when another one becomes current. The wrapper ignores taps so
          the page stays scrollable around the pill. */}
      <nav
        aria-label={t('nav.menu')}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2"
      >
        <ul className="pointer-events-auto grid grid-cols-3 gap-0.5 rounded-[1.375rem] bg-surface-raised p-1 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_6px_18px_rgb(0_0_0/0.12)] ring-1 ring-line dark:ring-white/10">
          {NAV_ITEMS.map(({ to, labelKey, icon: Icon, also }) => (
            <li key={to} className="w-[5.75rem]" data-testid="nav-slot">
              <Link
                to={to}
                // A plain Link: NavLink would drop aria-current inside a level, drill or review.
                aria-current={active(to, also) ? 'page' : undefined}
                className={[
                  'flex h-[3.25rem] w-full flex-col items-center justify-center gap-0.5 rounded-[1.125rem] px-1 text-[11px] font-semibold leading-tight transition-colors',
                  active(to, also) ? 'bg-accent-fill text-accent-fill-fg' : 'text-fg-muted hover:text-fg',
                ].join(' ')}
              >
                <Icon className="h-[22px] w-[22px] shrink-0" />
                <span className="max-w-full truncate">{t(labelKey)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
