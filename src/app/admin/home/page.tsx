'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { differenceInCalendarDays, format } from 'date-fns';
import { FiGrid, FiShoppingBag, FiCheckCircle, FiCalendar, FiCamera, FiArrowRight, FiPlus, FiMessageSquare } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import { Card, CardHeader, KpiTile, PageHeader, EmptyState, btn } from '@/components/ui/kit';
import { productStatusOptions } from '@/components/admin/constants';
import BrandAvatar from '@/components/admin/BrandAvatar';

const SYSTEM_KEYS = new Set([
  'name', 'priority', 'retail_price', 'category_review_date', 'buyer', 'store_count',
  'route_to_market', 'hq_location', 'cmg', 'brand_lead', 'comments', '_delete_row', 'notes',
]);

type Scorecard = { id: string; title: string; last_modified?: string; data?: { columns?: any[]; rows?: any[] } };
type Notification = { id: string; actor_name: string; actor_brand?: string | null; action_type: string; scorecard_id: string; scorecard_name: string; row_id: string; row_name: string; store_name?: string | null; created_at: string };
type Visit = { id: string; photo_url: string; visit_date: string; store_name: string | null; brands: string[] };

const chainKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, '');

function timeAgo(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function useHomeData() {
  const [scorecards, setScorecards] = useState<Scorecard[] | null>(null);
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [visits, setVisits] = useState<{ data: Visit[]; count: number } | null>(null);
  const [name, setName] = useState('');
  // Time-of-day text is computed after mount; the server renders in UTC.
  const [today, setToday] = useState<{ date: string; greeting: string } | null>(null);

  useEffect(() => {
    const get = (url: string) => fetch(url, { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    get('/api/scorecards').then(d => setScorecards(Array.isArray(d) ? d : []));
    get('/api/admin/notifications').then(d => setNotifications(d?.notifications ?? []));
    get('/api/market-visits?limit=8').then(d => setVisits({ data: d?.data ?? [], count: d?.count ?? 0 }));
    setToday({ date: format(new Date(), 'EEEE, MMMM d'), greeting: greeting() });
    get('/api/auth/me').then(d => {
      const saved: string = d?.user?.name && d.user.name !== d.user.email ? d.user.name : '';
      const raw: string = saved || d?.user?.email?.split('@')[0] || '';
      setName(raw ? raw.split(/[\s@]/)[0].replace(/^./, c => c.toUpperCase()) : '');
    });
  }, []);

  return { scorecards, notifications, visits, name, today };
}

function computeStats(scorecards: Scorecard[]) {
  const chains = new Set<string>();
  const statusCounts: Record<string, number> = {};
  let placements = 0;
  let authorized = 0;
  const reviews: { scorecardId: string; brand: string; chain: string; rowId: string; date: Date; days: number }[] = [];
  const brands = scorecards.map(sc => {
    const cols = sc.data?.columns ?? [];
    const rows = sc.data?.rows ?? [];
    const productKeys = cols.map((c: any) => c.key).filter((k: string) => k && !SYSTEM_KEYS.has(k));
    let bPlacements = 0;
    let bAuthorized = 0;
    for (const row of rows) {
      if (row?.name) chains.add(chainKey(String(row.name)));
      for (const k of productKeys) {
        const v = row?.[k];
        if (!v || typeof v !== 'string') continue;
        statusCounts[v] = (statusCounts[v] ?? 0) + 1;
        bPlacements++;
        if (v.toLowerCase() === 'authorized') bAuthorized++;
      }
      const rd = row?.category_review_date;
      if (rd) {
        const date = new Date(rd);
        if (!isNaN(date.getTime())) {
          const days = differenceInCalendarDays(date, new Date());
          if (days >= -14 && days <= 60) {
            reviews.push({ scorecardId: sc.id, brand: sc.title, chain: String(row.name ?? ''), rowId: String(row.id), date, days });
          }
        }
      }
    }
    placements += bPlacements;
    authorized += bAuthorized;
    return {
      id: sc.id,
      title: sc.title || 'Untitled',
      chains: rows.filter((r: any) => r?.name).length,
      products: productKeys.length,
      pct: bPlacements ? Math.round((bAuthorized / bPlacements) * 100) : null,
      authorized: bAuthorized,
      placements: bPlacements,
      lastModified: sc.last_modified,
    };
  });
  reviews.sort((a, b) => a.days - b.days);
  return { brands, chains: chains.size, statusCounts, placements, authorized, reviews };
}

const STATUS_COLOR: Record<string, string> = {
  Authorized: '#10b981',
  'In Process': '#6366f1',
  Presented: '#8b5cf6',
  'Meeting Secured': '#f59e0b',
  'Category Review': '#14b8a6',
  'Open Review': '#0ea5e9',
  'In/Out': '#eab308',
  'On Hold': '#ec4899',
  'Buyer Passed': '#ef4444',
  Discontinued: '#94a3b8',
};

function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-100 ${className}`} />;
}

export default function AdminHome() {
  const { scorecards, notifications, visits, name, today } = useHomeData();
  const stats = useMemo(() => (scorecards ? computeStats(scorecards) : null), [scorecards]);
  const reviewsSoon = stats?.reviews.filter(r => r.days >= 0 && r.days <= 30).length ?? 0;
  const pct = stats && stats.placements ? Math.round((stats.authorized / stats.placements) * 100) : 0;
  const statusOrder = productStatusOptions.map(o => o.value).filter(s => stats?.statusCounts[s]);

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          eyebrow={today?.date ?? '\u00a0'}
          title={today ? `${today.greeting}${name ? `, ${name}` : ''}` : 'Welcome'}
          description="Where every brand stands across your retailers, and what needs attention next."
          actions={
            <>
              <Link href="/admin/market-visits?new=1" className={btn.secondary}><FiCamera className="h-4 w-4" />Log a visit</Link>
              <Link href="/admin/dashboard" className={btn.primary}><FiGrid className="h-4 w-4" />Open scorecards</Link>
            </>
          }
        />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {stats ? (
            <>
              <KpiTile label="Active brands" value={stats.brands.length} icon={<FiShoppingBag className="h-3.5 w-3.5" />} tone="blue" hint={`${stats.brands.reduce((n, b) => n + b.products, 0)} products tracked`} />
              <KpiTile label="Retail chains" value={stats.chains} icon={<FiGrid className="h-3.5 w-3.5" />} tone="violet" hint="Unique chains across all scorecards" />
              <KpiTile label="Authorization rate" value={`${pct}%`} icon={<FiCheckCircle className="h-3.5 w-3.5" />} tone="green" hint={`${stats.authorized.toLocaleString()} of ${stats.placements.toLocaleString()} placements`} />
              <KpiTile label="Reviews next 30 days" value={reviewsSoon} icon={<FiCalendar className="h-3.5 w-3.5" />} tone="amber" hint={reviewsSoon ? 'Prep buyer materials' : 'Nothing scheduled'} />
            </>
          ) : (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[118px] rounded-2xl" />)
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Pipeline across all brands" subtitle="Every product × chain placement, by current status" />
            <div className="px-5 pb-5 pt-4">
              {!stats ? (
                <Skeleton className="h-24" />
              ) : stats.placements === 0 ? (
                <EmptyState title="No placements yet" description="Add products and statuses to a scorecard to see the pipeline." />
              ) : (
                <>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    {statusOrder.map(s => (
                      <div
                        key={s}
                        title={`${s}: ${stats.statusCounts[s]}`}
                        style={{ width: `${(stats.statusCounts[s] / stats.placements) * 100}%`, background: STATUS_COLOR[s] ?? '#cbd5e1' }}
                      />
                    ))}
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
                    {statusOrder.map(s => (
                      <div key={s} className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[s] ?? '#cbd5e1' }} />
                          <span className="truncate text-xs text-slate-500">{s}</span>
                        </div>
                        <p className="mt-0.5 pl-3.5 text-lg font-semibold tabular-nums text-slate-900">{stats.statusCounts[s].toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Category reviews" subtitle="Overdue and next 60 days" />
            <div className="px-2 pb-3 pt-2">
              {!stats ? (
                <div className="space-y-2 p-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : stats.reviews.length === 0 ? (
                <EmptyState icon={<FiCalendar className="h-5 w-5" />} title="No reviews on the calendar" description="Set a Category Review date on a chain to track it here." />
              ) : (
                <ul className="max-h-[260px] overflow-y-auto">
                  {stats.reviews.slice(0, 12).map(r => (
                    <li key={`${r.scorecardId}-${r.rowId}`}>
                      <Link
                        href={`/admin/dashboard?scorecard=${encodeURIComponent(r.scorecardId)}&row=${encodeURIComponent(r.rowId)}`}
                        className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-slate-50"
                      >
                        <span className="grid w-11 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white py-1 leading-none">
                          <span className="text-[9px] font-semibold uppercase text-rose-500">{format(r.date, 'MMM')}</span>
                          <span className="text-base font-semibold text-slate-900">{format(r.date, 'd')}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-800">{r.chain}</span>
                          <span className="block truncate text-xs text-slate-500">{r.brand}</span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            r.days < 0 ? 'bg-slate-100 text-slate-500' : r.days <= 14 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {r.days < 0 ? `${-r.days}d ago` : r.days === 0 ? 'Today' : `in ${r.days}d`}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader
              title="Brands"
              subtitle="Authorization progress per brand, most recently updated first"
              action={<Link href="/admin/dashboard" className={btn.ghost}>All scorecards<FiArrowRight className="h-3.5 w-3.5" /></Link>}
            />
            <div className="px-2 pb-2 pt-2">
              {!stats ? (
                <div className="space-y-2 p-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {stats.brands.slice(0, 10).map(b => (
                    <li key={b.id}>
                      <Link href={`/admin/dashboard?scorecard=${encodeURIComponent(b.id)}`} className="group flex items-center gap-4 rounded-xl px-3 py-3 hover:bg-slate-50">
                        <BrandAvatar name={b.title} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">{b.title}</span>
                          <span className="block text-xs text-slate-500">
                            {b.chains} chains · {b.products} products{b.lastModified ? ` · updated ${timeAgo(b.lastModified)}` : ''}
                          </span>
                        </span>
                        <span className="hidden w-40 shrink-0 sm:block">
                          <span className="flex items-center justify-between text-xs">
                            <span className="text-slate-500">{b.authorized}/{b.placements}</span>
                            <span className="font-semibold tabular-nums text-slate-900">{b.pct === null ? '—' : `${b.pct}%`}</span>
                          </span>
                          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${b.pct ?? 0}%` }} />
                          </span>
                        </span>
                        <FiArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card className="flex flex-col">
            <CardHeader title="What's new" subtitle="Comments and updates from the team and clients" />
            <div className="relative flex-1 px-2 pb-3 pt-2 lg:min-h-[360px]">
              {!notifications ? (
                <div className="space-y-2 p-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : notifications.length === 0 ? (
                <EmptyState icon={<FiMessageSquare className="h-5 w-5" />} title="All quiet" description="New comments on any scorecard will show up here." />
              ) : (
                <ul className="max-h-[420px] overflow-y-auto overscroll-contain lg:absolute lg:inset-x-2 lg:bottom-3 lg:top-2 lg:max-h-none">
                  {notifications.slice(0, 40).map(n => {
                    const qs = new URLSearchParams({ scorecard: n.scorecard_id });
                    if (n.row_id) qs.set('row', n.row_id);
                    if (n.store_name) qs.set('store', n.store_name);
                    return (
                      <li key={n.id}>
                        <Link href={`/admin/dashboard?${qs.toString()}`} className="flex gap-3 rounded-xl px-3 py-2.5 hover:bg-slate-50">
                          <span className="relative h-9 w-9 shrink-0">
                            <span className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-xs font-semibold uppercase text-blue-700">
                              {initials(n.actor_name)}
                            </span>
                            {n.actor_brand && (
                              <BrandAvatar name={n.actor_brand} size={18} logoOnly className="absolute -bottom-1 -right-1 !rounded-md ring-2 ring-white" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 text-sm leading-snug text-slate-600">
                            <span className="font-medium capitalize text-slate-900">{n.actor_name}</span>
                            {n.actor_brand && n.actor_brand !== n.scorecard_name && <span className="text-slate-400"> · {n.actor_brand}</span>}
                            {n.action_type === 'comment_updated' ? ' edited a comment on ' : ' commented on '}
                            <span className="font-medium text-slate-800">{n.store_name || n.row_name}</span>
                            <span className="mt-0.5 block text-xs text-slate-400">{n.scorecard_name} · {timeAgo(n.created_at)}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader
            title="Latest from the field"
            subtitle={visits ? `${visits.count.toLocaleString()} market visits logged` : undefined}
            action={<Link href="/admin/market-visits" className={btn.ghost}>All visits<FiArrowRight className="h-3.5 w-3.5" /></Link>}
          />
          <div className="p-5 pt-4">
            {!visits ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-xl" />)}</div>
            ) : visits.data.length === 0 ? (
              <EmptyState
                icon={<FiCamera className="h-5 w-5" />}
                title="No visits yet"
                description="Shelf photos from store visits will appear here."
                action={<Link href="/admin/market-visits?new=1" className={btn.primary}><FiPlus className="h-4 w-4" />Log a visit</Link>}
              />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {visits.data.map(v => (
                  <Link key={v.id} href="/admin/market-visits" className="group relative block aspect-[4/5] overflow-hidden rounded-xl bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs, not optimizable by next/image */}
                    <img src={v.photo_url} alt={v.store_name ?? 'Shelf photo'} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-2.5 pt-8">
                      <span className="block truncate text-xs font-semibold text-white">{v.store_name || 'Unknown store'}</span>
                      <span className="block truncate text-[10.5px] text-white/75">{v.brands?.join(', ')}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Card>
      </main>
    </div>
  );
}
