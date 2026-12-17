'use client';

import { useEffect, useState, useRef } from 'react';
import AdminDataGrid, { NavigateToPayload } from '@/components/admin/AdminDataGrid';
import AdminHeader from '@/components/admin/AdminHeader';
import { SafariErrorBoundary } from '@/components/ui/SafariErrorBoundary';
import NotificationBell from '@/components/admin/NotificationBell';

export default function AdminDashboard() {
  const [user, setUser] = useState<any>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigateToRef = useRef<((payload: NavigateToPayload) => void) | null>(null);
  const refreshCommentsRef = useRef<((scorecardId: string) => void) | null>(null);

  // Phone viewports can't render the scorecard grid — bounce to market visits
  // before any dashboard shell paints so the user never sees a flash of the
  // unusable layout. Runs synchronously on first render to avoid a flicker.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const redirectIfPhone = () => {
      if (window.innerWidth < 640) {
        window.location.replace('/admin/market-visits');
      }
    };
    redirectIfPhone();
    window.addEventListener('resize', redirectIfPhone);
    return () => window.removeEventListener('resize', redirectIfPhone);
  }, []);

  useEffect(() => {
    const fetchUser = async () => {
      setLoadingUser(true);
      setError(null);
      try {
        const res = await fetch('/api/auth/me', { credentials: 'include' });
        if (!res.ok) {
          setUser(null);
          setError('Authentication failed');
          setLoadingUser(false);
          return;
        }
        const data = await res.json();
        setUser(data.user);
      } catch (err) {
        console.error('Failed to fetch user:', err);
        setUser(null);
        setError('Failed to load user data');
      }
      setLoadingUser(false);
    };
    fetchUser();
  }, []);

  // Deep link from search, Home and the global bell: ?scorecard=&row=&store=
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const run = (search: string) => {
      const params = new URLSearchParams(search);
      const scorecardId = params.get('scorecard');
      if (!scorecardId) return;
      const started = Date.now();
      const tryNavigate = () => {
        if (cancelled) return;
        if (navigateToRef.current) {
          navigateToRef.current({ scorecardId, rowId: params.get('row') ?? undefined, storeName: params.get('store') });
          window.history.replaceState(null, '', window.location.pathname);
        } else if (Date.now() - started < 5000) {
          setTimeout(tryNavigate, 100);
        }
      };
      tryNavigate();
    };
    run(window.location.search);
    // Ctrl+K picks while already on this page don't remount it.
    const onDeepLink = (e: Event) => {
      const href = (e as CustomEvent<string>).detail || '';
      if (href.startsWith('/admin/dashboard')) run(href.slice(href.indexOf('?') + 1));
    };
    window.addEventListener('admin:deeplink', onDeepLink);
    return () => { cancelled = true; window.removeEventListener('admin:deeplink', onDeepLink); };
  }, [user]);

  if (loadingUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-slate-200 border-t-blue-600 mx-auto mb-4"></div>
          <p className="text-sm text-slate-500 font-medium">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="bg-white border border-red-200 text-slate-700 px-6 py-5 rounded-xl shadow-sm max-w-md" role="alert">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-2 h-2 rounded-full bg-red-500"></div>
            <strong className="font-semibold text-slate-900">Connection Error</strong>
          </div>
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!user || !user.role) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="bg-white border border-red-200 text-slate-700 px-6 py-5 rounded-xl shadow-sm max-w-md" role="alert">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-2 h-2 rounded-full bg-red-500"></div>
            <strong className="font-semibold text-slate-900">Unauthorized</strong>
          </div>
          <p className="text-sm text-slate-600">You do not have access to this page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader
        rightContent={
          <NotificationBell
            onNotificationClick={(payload) => {
              navigateToRef.current?.(payload);
            }}
            onNewActivity={(scorecardIds) => {
              scorecardIds.forEach(id => refreshCommentsRef.current?.(id));
            }}
          />
        }
      />
      <main className="w-full max-w-none px-0 py-0 flex justify-center">
        <div className="w-full">
          <SafariErrorBoundary>
            <AdminDataGrid
              userRole={user.role}
              key={user.role}
              navigateToRef={navigateToRef}
              refreshCommentsRef={refreshCommentsRef}
            />
          </SafariErrorBoundary>
        </div>
      </main>
    </div>
  );
}
