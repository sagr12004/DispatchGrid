import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { accountApi } from '../api/account.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { homeFor } from '../auth/home.ts';
import { initials, NAV, ROLE_LABELS } from './nav.ts';

export function AppShell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const alerts = useQuery({
    queryKey: ['account', 'notifications'],
    queryFn: accountApi.notifications,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  if (!user) return null;

  const links = NAV[user.role];
  const unread = alerts.data?.unread ?? 0;

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to={homeFor(user.role)} className="px-5 pb-2 pt-6">
        <span className="font-display text-2xl tracking-tight text-slate-900">DispatchGrid</span>
      </Link>
      <p className="px-5 pb-4 text-xs text-slate-500">{ROLE_LABELS[user.role]}</p>

      <nav className="flex-1 px-3">
        <ul className="space-y-1">
          {links.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `block rounded-xl px-3 py-2.5 text-sm transition ${
                    isActive
                      ? 'bg-white font-medium text-brand-700 shadow-sm'
                      : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                  }`
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="px-5 py-4">
        <p className="truncate text-sm font-medium text-slate-800">{user.fullName}</p>
        <p className="truncate text-xs text-slate-500">{user.email}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f3f6fb]">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute -left-24 top-0 h-72 w-72 rounded-full bg-brand-100/80 blur-3xl" />
        <div className="absolute right-0 top-24 h-64 w-64 rounded-full bg-sky-100/70 blur-3xl" />
      </div>

      <aside className="fixed inset-y-0 left-0 hidden w-60 md:block">{sidebar}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-slate-900/30"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 h-full w-64 bg-[#f3f6fb]">{sidebar}</aside>
        </div>
      )}

      <div className="md:pl-60">
        <header className="sticky top-0 z-20 border-b border-white/70 bg-[#f3f6fb]/80 backdrop-blur">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-8">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 md:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                Menu
              </button>
              <span className="font-display text-xl text-slate-900 md:hidden">DispatchGrid</span>
            </div>

            <div className="flex items-center gap-2">
              <Link
                to="/notifications"
                className="relative rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:border-brand-600"
                aria-label="Notifications"
              >
                Alerts
                {unread > 0 && (
                  <span className="ml-2 rounded-full bg-brand-600 px-1.5 text-[10px] font-medium text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1 pl-1 pr-3 hover:border-brand-600"
                  onClick={() => setMenuOpen((value) => !value)}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-xs font-semibold text-white">
                    {initials(user.fullName)}
                  </span>
                  <span className="hidden text-left text-sm sm:block">
                    <span className="block font-medium text-slate-800">{user.fullName}</span>
                    <span className="block text-xs text-slate-500">{ROLE_LABELS[user.role]}</span>
                  </span>
                </button>
                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-44 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 shadow-lg">
                    <Link to="/profile" className="block px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      Profile
                    </Link>
                    <Link to="/settings" className="block px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      Settings
                    </Link>
                    <button
                      type="button"
                      className="block w-full px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
                      onClick={() => {
                        void signOut().then(() => navigate('/signin'));
                      }}
                    >
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
