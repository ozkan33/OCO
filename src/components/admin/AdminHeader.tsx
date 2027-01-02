'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { FiLogOut, FiSearch, FiSettings } from 'react-icons/fi';
import { LogoMark } from '@/components/layout/Logo';
import { Role, ROLE_LABELS } from '../../../lib/rbac';
import AdminRail from './shell/AdminRail';
import CommandPalette from './shell/CommandPalette';
import NotificationBell from './NotificationBell';
import { PAGE_TITLES } from './shell/nav';

const ROLE_CACHE_KEY = 'admin.shell.role';

interface AdminHeaderProps {
  rightContent?: React.ReactNode;
}

export default function AdminHeader({ rightContent }: AdminHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<any>(null);
  const [role, setRole] = useState<string | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Cached role lets the rail fill in before /api/auth/me returns. Read in an
    // effect, not the state initializer, so SSR and hydration markup match.
    try {
      const cached = sessionStorage.getItem(ROLE_CACHE_KEY);
      if (cached) setRole(cached);
    } catch {}
    fetch('/api/auth/me', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d?.user) return;
        setUser(d.user);
        const r = String(d.user.role || '').toUpperCase();
        if (!r) return;
        setRole(r);
        try { sessionStorage.setItem(ROLE_CACHE_KEY, r); } catch {}
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(o => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!showUserMenu) return;
    const handler = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setShowUserMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showUserMenu]);

  const handleLogout = async () => {
    await fetch('/api/auth/log-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ action: 'logout' }) }).catch(() => {});
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    try { sessionStorage.removeItem(ROLE_CACHE_KEY); } catch {}
    window.location.href = '/auth/login';
  };

  const savedName = user?.name && user.name !== user.email ? user.name : '';
  const rawName = savedName || user?.email?.split('@')[0] || '';
  const cleanName = rawName.includes('@') ? rawName.split('@')[0] : rawName;
  const displayName = cleanName ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1) : '';
  const initial = displayName.charAt(0).toUpperCase() || '·';
  const roleLabel = role ? ROLE_LABELS[role as Role] ?? 'Admin' : '';
  const isFsr = role === 'FIELD_SALES_REP';
  const title = Object.entries(PAGE_TITLES).find(([href]) => pathname.startsWith(href))?.[1] ?? '';

  // Pages other than the dashboard don't pass a bell; give them one that
  // deep-links into the scorecard the notification is about.
  const showGlobalBell = !rightContent && (role === 'ADMIN' || role === 'KEY_ACCOUNT_MANAGER' || role === 'FIELD_SALES_REP');

  return (
    <>
      <AdminRail role={role} pathname={pathname} />
      <header
        className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/80 backdrop-blur-md"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex h-14 items-center gap-3 px-3 sm:px-6">
          <Link href="/" aria-label="3Brothers Marketing home" className="sm:hidden">
            <LogoMark size={28} />
          </Link>
          <div className="min-w-0 flex-1 sm:flex-none">
            <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">{title}</p>
            {isFsr && displayName && (
              <p className="truncate text-xs leading-tight text-slate-500 sm:hidden">{displayName}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="ml-auto hidden h-9 w-full max-w-md items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-400 transition-colors hover:border-slate-300 hover:bg-white sm:flex"
          >
            <FiSearch className="h-4 w-4" />
            <span className="flex-1 text-left">Search brands and pages</span>
            <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400">Ctrl K</kbd>
          </button>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search"
              className="grid h-10 w-10 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 sm:hidden"
            >
              <FiSearch className="h-[18px] w-[18px]" />
            </button>
            {rightContent}
            {showGlobalBell && (
              <NotificationBell
                onNotificationClick={({ scorecardId, rowId, storeName }) => {
                  const qs = new URLSearchParams({ scorecard: scorecardId });
                  if (rowId) qs.set('row', String(rowId));
                  if (storeName) qs.set('store', storeName);
                  router.push(`/admin/dashboard?${qs.toString()}`);
                }}
              />
            )}
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 transition-colors hover:bg-slate-100 sm:pr-3"
                aria-label="User menu"
                aria-expanded={showUserMenu}
                aria-haspopup="true"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-slate-700 to-slate-900 text-xs font-semibold text-white">
                  {initial}
                </span>
                <span className="hidden flex-col items-start sm:flex">
                  <span className="max-w-[120px] truncate text-sm font-medium leading-tight text-slate-800">{displayName}</span>
                  <span className="text-[10.5px] leading-tight text-slate-400">{roleLabel}</span>
                </span>
              </button>
              {showUserMenu && (
                <div className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  <div className="px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-slate-900">{displayName}</p>
                    {user?.email && <p className="truncate text-xs text-slate-500">{user.email}</p>}
                  </div>
                  <div className="my-1 h-px bg-slate-100" />
                  <Link
                    href="/admin/settings"
                    onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <FiSettings className="h-4 w-4 text-slate-400" />
                    Settings
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-red-50 hover:text-red-700"
                  >
                    <FiLogOut className="h-4 w-4 text-slate-400" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
            {isFsr && (
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-sm font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700"
              >
                <FiLogOut className="hidden h-4 w-4 sm:block" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} role={role} />
    </>
  );
}
