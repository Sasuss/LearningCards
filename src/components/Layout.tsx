import { NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { BarChart3, Library, Settings, Upload } from 'lucide-react';
import { useProgress } from '../hooks/data';
import { StreakBadge } from './ui';

const NAV = [
  { to: '/', key: 'nav.library', icon: Library, end: true },
  { to: '/import', key: 'nav.import', icon: Upload, end: false },
  { to: '/stats', key: 'nav.stats', icon: BarChart3, end: false },
  { to: '/settings', key: 'nav.settings', icon: Settings, end: false },
] as const;

function Logo() {
  return (
    <span className="flex items-center gap-2">
      <img src="./icon.svg" alt="" className="h-7 w-7" />
      <span className="font-display text-xl font-semibold tracking-tight">Learning Cards</span>
    </span>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const progress = useProgress();
  const streak = progress ? <StreakBadge days={progress.current} active={progress.todayDone} compact /> : null;

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-5 md:flex">
        <div className="px-2">
          <Logo />
        </div>
        <nav className="mt-8 flex flex-col gap-1" aria-label={t('nav.main')}>
          {NAV.map(({ to, key, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-md px-3 py-2 font-semibold transition-colors ${
                  isActive ? 'bg-pine-soft text-pine' : 'text-ink hover:bg-sunken'
                }`
              }
            >
              <Icon size={20} strokeWidth={2.4} />
              {t(key)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2 px-3 text-sm text-muted">
          {streak}
          <span>{t('streak.short')}</span>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-3 md:hidden">
        <Logo />
        {streak}
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-28 md:px-8 md:pt-10 md:pb-12">
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label={t('nav.main')}
      >
        {NAV.map(({ to, key, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2 text-xs font-semibold ${isActive ? 'text-pine' : 'text-muted'}`
            }
          >
            <Icon size={22} strokeWidth={2.4} />
            {t(key)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
