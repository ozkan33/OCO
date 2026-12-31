'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { differenceInCalendarDays, format, startOfMonth } from 'date-fns';
import { FiGrid, FiShoppingBag, FiCheckCircle, FiCalendar, FiCamera, FiArrowRight, FiPlus, FiMessageSquare, FiChevronRight, FiUsers } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import { Card, CardHeader, Drawer, FilterChip, KpiTile, PageHeader, EmptyState, btn } from '@/components/ui/kit';
import { productStatusOptions } from '@/components/admin/constants';
import BrandAvatar from '@/components/admin/BrandAvatar';
import type { RetailerHub } from '../../../../lib/retailerHub';
import { chainKey, SCORECARD_SYSTEM_KEYS, STATUS_COLOR } from '../../../../lib/chainKey';
import { isTaskAlert } from '../../../../lib/taskTypes';

type Scorecard = { id: string; title: string; last_modified?: string; data?: { columns?: any[]; rows?: any[] } };
type Notification = { id: string; actor_name: string; actor_brand?: string | null; action_type: string; scorecard_id: string; scorecard_name: string; row_id: string; row_name: string; store_name?: string | null; created_at: string };
type Visit = { id: string; photo_url: string; visit_date: string; store_name: string | null; brands: string[] };

type Activity = {
  people: Record<string, string>;
  notes: { userId: string; scorecardId: string; rowId: string; at: string }[];
  visits: { id: string; userId: string; brands: string[]; at: string }[];
  visitRows: Record<string, { scorecardId: string; rowId: string }[]>;
};
type ListItem = { key: string; name: string; title: string; detail: string; note?: string; href: string };
type Panel = { title: string; subtitle: string; items: ListItem[] };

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
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function useHomeData() {
  const [scorecards, setScorecards] = useState<Scorecard[] | null>(null);
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [activity, setActivity] = useState<Activity | null | 'error'>(null);
  const [name, setName] = useState('');
  // Time-of-day text is computed after mount; the server renders in UTC.
  const [today, setToday] = useState<{ date: string; greeting: string } | null>(null);

  useEffect(() => {
    const get = (url: string) => fetch(url, { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    get('/api/scorecards').then(d => setScorecards(Array.isArray(d) ? d : []));
    get('/api/admin/notifications').then(d => setNotifications((d?.notifications ?? []).filter((n: Notification) => !isTaskAlert(n.action_type))));
    get('/api/admin/home-activity').then(d => setActivity(d ?? 'error'));
    setToday({ date: format(new Date(), 'EEEE, MMMM d'), greeting: greeting() });
    get('/api/auth/me').then(d => {
      const saved: string = d?.user?.name && d.user.name !== d.user.email ? d.user.name : '';
      const raw: string = saved || d?.user?.email?.split('@')[0] || '';
      setName(raw ? raw.split(/[\s@]/)[0].replace(/^./, c => c.toUpperCase()) : '');
    });
  }, []);

  return { scorecards, notifications, activity, name, today };
}

// market_visits has no chain column, so a customer's visits come from the
// retailer endpoint, which finds them through the scorecard rows.
function useVisits(brand: string | null, customer: string) {
  const [visits, setVisits] = useState<{ data: Visit[]; count: number } | null>(null);
  useEffect(() => {
    let stale = false;
    setVisits(null);
    const qs = new URLSearchParams({ limit: '8' });
    if (brand) qs.set('brand', brand);
    fetch(customer ? `/api/admin/retailers/${encodeURIComponent(customer)}` : `/api/market-visits?${qs}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(d => {
        if (stale) return;
        if (!customer) { setVisits({ data: d?.data ?? [], count: d?.count ?? 0 }); return; }
        const rows = ((d as RetailerHub | null)?.visits ?? []).filter(v => !brand || v.brands.includes(brand));
        setVisits({ data: rows.slice(0, 8).map(v => ({ id: v.id, photo_url: v.photoUrl ?? '', visit_date: v.date, store_name: v.store, brands: v.brands })), count: rows.length });
      });
    return () => { stale = true; };
  }, [brand, customer]);
  return visits;
}

const rowHref = (scorecardId: string, rowId: string) =>
  `/admin/dashboard?scorecard=${encodeURIComponent(scorecardId)}&row=${encodeURIComponent(rowId)}`;

function computeStats(scorecards: Scorecard[], brandId: string, customer: string) {
  const chains = new Map<string, { name: string; authorized: ListItem[] }>();
  const products: { key: string; brand: string; scorecardId: string; name: string; authorizedIn: number }[] = [];
  const byStatus: Record<string, ListItem[]> = {};
  const reviews: { scorecardId: string; brand: string; chain: string; rowId: string; date: Date; days: number }[] = [];
  let placements = 0;
  let authorized = 0;

  const brands = scorecards.filter(sc => !brandId || sc.id === brandId).map(sc => {
    const brand = sc.title || 'Untitled';
    const productCols = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
    const rows = (sc.data?.rows ?? []).filter((r: any) => r?.name && (!customer || chainKey(String(r.name)) === customer));
    const authorizedIn: Record<string, number> = {};
    let bPlacements = 0;
    let bAuthorized = 0;
    for (const row of rows) {
      const chain = String(row.name);
      const rowId = String(row.id);
      const ck = chainKey(chain);
      if (!chains.has(ck)) chains.set(ck, { name: chain, authorized: [] });
      for (const col of productCols) {
        const v = row[col.key];
        if (!v || typeof v !== 'string') continue;
        const item: ListItem = {
          key: `${sc.id}-${rowId}-${col.key}`,
          name: brand,
          title: `${brand} · ${col.name ?? col.key}`,
          detail: chain,
          href: rowHref(sc.id, rowId),
        };
        (byStatus[v] ??= []).push(item);
        bPlacements++;
        if (v.toLowerCase() === 'authorized') {
          bAuthorized++;
          authorizedIn[col.key] = (authorizedIn[col.key] ?? 0) + 1;
          chains.get(ck)!.authorized.push(item);
        }
      }
      if (row.category_review_date) {
        const date = new Date(row.category_review_date);
        if (!isNaN(date.getTime())) {
          const days = differenceInCalendarDays(date, new Date());
          if (days >= -14 && days <= 60) reviews.push({ scorecardId: sc.id, brand, chain, rowId, date, days });
        }
      }
    }
    for (const col of productCols) {
      products.push({ key: `${sc.id}-${col.key}`, brand, scorecardId: sc.id, name: col.name ?? col.key, authorizedIn: authorizedIn[col.key] ?? 0 });
    }
    placements += bPlacements;
    authorized += bAuthorized;
    return {
      id: sc.id,
      title: brand,
      chains: rows.length,
      products: productCols.length,
      pct: bPlacements ? Math.round((bAuthorized / bPlacements) * 100) : null,
      authorized: bAuthorized,
      placements: bPlacements,
      lastModified: sc.last_modified,
    };
  }).filter(b => !customer || b.chains > 0);

  reviews.sort((a, b) => a.days - b.days);
  return { brands, chains, products, byStatus, placements, authorized, reviews };
}

const FILTER_CLASS = 'h-10 w-full min-w-0 truncate rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-sm font-medium text-slate-700 shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 sm:w-48';

function TileButton({ onClick, label, children }: { onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="block h-full rounded-2xl text-left transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 [&>div]:h-full">
      {children}
    </button>
  );
}

function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-100 ${className}`} />;
}

export default function AdminHome() {
  const { scorecards, notifications, activity, name, today } = useHomeData();
  const [brandId, setBrandId] = useState('');
  const [customer, setCustomer] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);

  const brandOptions = useMemo(
    () => (scorecards ?? []).map(sc => ({ id: sc.id, title: sc.title || 'Untitled' })).sort((a, b) => a.title.localeCompare(b.title)),
    [scorecards],
  );
  const { customerOptions, rowChain } = useMemo(() => {
    const names = new Map<string, string>();
    const rows = new Map<string, string>();
    for (const sc of scorecards ?? []) {
      for (const r of sc.data?.rows ?? []) {
        if (!r?.name) continue;
        const ck = chainKey(String(r.name));
        if (!names.has(ck)) names.set(ck, String(r.name).trim());
        rows.set(`${sc.id}:${r.id}`, ck);
      }
    }
    return { customerOptions: [...names].sort((a, b) => a[1].localeCompare(b[1])), rowChain: rows };
  }, [scorecards]);
  const brandTitle = brandOptions.find(b => b.id === brandId)?.title ?? null;
  const customerName = customerOptions.find(([k]) => k === customer)?.[1] ?? null;

  const visits = useVisits(brandTitle, customer);
  const stats = useMemo(() => (scorecards ? computeStats(scorecards, brandId, customer) : null), [scorecards, brandId, customer]);
  const pct = stats && stats.placements ? Math.round((stats.authorized / stats.placements) * 100) : 0;
  const statusOrder = productStatusOptions.map(o => o.value).filter(s => stats?.byStatus[s]);
  const topStatus = Math.max(1, ...statusOrder.map(s => stats!.byStatus[s].length));
  const activeProducts = stats?.products.filter(p => p.authorizedIn > 0) ?? [];
  const listedChains = stats ? [...stats.chains.values()].filter(c => c.authorized.length > 0) : [];
  const reviewsSoon = stats?.reviews.filter(r => r.days >= 0 && r.days <= 30) ?? [];

  const matches = (scorecardId: string, rowId: string) =>
    (!brandId || scorecardId === brandId) && (!customer || rowChain.get(`${scorecardId}:${rowId}`) === customer);
  const visitInChain = (id: string) =>
    !customer || (!!activity && activity !== 'error' && !!activity.visitRows[id]?.some(r => rowChain.get(`${r.scorecardId}:${r.rowId}`) === customer));

  const shownNotifications = notifications?.filter(n =>
    (!brandId || n.scorecard_id === brandId) &&
    (!customer || (rowChain.get(`${n.scorecard_id}:${n.row_id}`) ?? chainKey(n.row_name ?? '')) === customer)) ?? null;

  const mostActive = (() => {
    if (!activity || activity === 'error') return [];
    const monthStart = startOfMonth(new Date()).getTime();
    const tally = new Map<string, { notes: number; visits: number }>();
    const add = (id: string, field: 'notes' | 'visits') => {
      const t = tally.get(id) ?? { notes: 0, visits: 0 };
      t[field]++;
      tally.set(id, t);
    };
    for (const n of activity.notes) if (new Date(n.at).getTime() >= monthStart && matches(n.scorecardId, n.rowId)) add(n.userId, 'notes');
    for (const v of activity.visits) {
      if (new Date(v.at).getTime() >= monthStart && (!brandTitle || v.brands.includes(brandTitle)) && visitInChain(v.id)) add(v.userId, 'visits');
    }
    return [...tally].map(([id, t]) => ({ id, name: activity.people[id], ...t })).sort((a, b) => b.notes + b.visits - a.notes - a.visits).slice(0, 5);
  })();

  const scope = [brandTitle ?? 'All brands', customerName ?? 'All customers'].join(' · ');

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          eyebrow={today?.date ?? '\u00a0'}
          title={today ? `${today.greeting}${name ? `, ${name}` : ''}` : 'Welcome'}
          description="Your month at a glance. Click any number to see what's behind it."
          actions={
            <>
              <Link href="/admin/market-visits?new=1" className={btn.secondary}><FiCamera className="h-4 w-4" />Log a visit</Link>
              <Link href="/admin/dashboard" className={btn.primary}><FiGrid className="h-4 w-4" />Open scorecards</Link>
            </>
          }
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select aria-label="Brand" value={brandId} onChange={e => setBrandId(e.target.value)} className={FILTER_CLASS}>
              <option value="">All brands</option>
              {brandOptions.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
            <select aria-label="Customer" value={customer} onChange={e => setCustomer(e.target.value)} className={FILTER_CLASS}>
              <option value="">All customers</option>
              {customerOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
          {(brandTitle || customerName) && (
            <div className="flex flex-wrap items-center gap-2">
              {brandTitle && <FilterChip label={brandTitle} onClear={() => setBrandId('')} />}
              {customerName && <FilterChip label={customerName} onClear={() => setCustomer('')} />}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {stats ? (
            <>
              <TileButton
                label="Show active products"
                onClick={() => setPanel({
                  title: 'Active products',
                  subtitle: `Authorized in at least one chain · ${scope}`,
                  items: [...activeProducts].sort((a, b) => b.authorizedIn - a.authorizedIn).map(p => ({
                    key: p.key, name: p.brand, title: p.name, detail: p.brand,
                    note: `${p.authorizedIn} ${p.authorizedIn === 1 ? 'chain' : 'chains'}`,
                    href: `/admin/dashboard?scorecard=${encodeURIComponent(p.scorecardId)}`,
                  })),
                })}
              >
                <KpiTile label="Active products" value={activeProducts.length} icon={<FiShoppingBag className="h-3.5 w-3.5" />} tone="blue" hint={`of ${stats.products.length} tracked`} />
              </TileButton>
              <TileButton
                label="Show listed retailers"
                onClick={() => setPanel({
                  title: 'Listed retailers',
                  subtitle: `At least one authorized product · ${scope}`,
                  items: listedChains.sort((a, b) => b.authorized.length - a.authorized.length).map(c => ({
                    key: chainKey(c.name), name: c.name, title: c.name,
                    detail: [...new Set(c.authorized.map(i => i.name))].join(', '),
                    note: `${c.authorized.length} authorized`,
                    href: `/admin/retailers/${chainKey(c.name)}`,
                  })),
                })}
              >
                <KpiTile label="Listed retailers" value={listedChains.length} icon={<FiGrid className="h-3.5 w-3.5" />} tone="violet" hint={`of ${stats.chains.size} on scorecards`} />
              </TileButton>
              <TileButton
                label="Show authorized placements"
                onClick={() => setPanel({ title: 'Authorized', subtitle: scope, items: Object.entries(stats.byStatus).filter(([k]) => k.toLowerCase() === 'authorized').flatMap(([, v]) => v) })}
              >
                <KpiTile label="Authorization rate" value={`${pct}%`} icon={<FiCheckCircle className="h-3.5 w-3.5" />} tone="green" hint={`${stats.authorized.toLocaleString()} of ${stats.placements.toLocaleString()} placements`} />
              </TileButton>
              <TileButton
                label="Show category reviews in the next 30 days"
                onClick={() => setPanel({
                  title: 'Reviews next 30 days',
                  subtitle: scope,
                  items: reviewsSoon.map(r => ({ key: `${r.scorecardId}-${r.rowId}`, name: r.brand, title: r.chain, detail: r.brand, note: format(r.date, 'MMM d'), href: rowHref(r.scorecardId, r.rowId) })),
                })}
              >
                <KpiTile label="Reviews next 30 days" value={reviewsSoon.length} icon={<FiCalendar className="h-3.5 w-3.5" />} tone="amber" hint={reviewsSoon.length ? 'Prep buyer materials' : 'Nothing scheduled'} />
              </TileButton>
            </>
          ) : (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[118px] rounded-2xl" />)
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Pipeline" subtitle="Every product × chain placement, by current status" />
            <div className="px-2 pb-3 pt-2">
              {!stats ? (
                <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
              ) : statusOrder.length === 0 ? (
                <EmptyState title="No placements here" description={brandId || customer ? 'Nothing matches these filters.' : 'Add products and statuses to a scorecard to see the pipeline.'} />
              ) : (
                <ul>
                  {statusOrder.map(s => {
                    const items = stats.byStatus[s];
                    return (
                      <li key={s}>
                        <button type="button" onClick={() => setPanel({ title: s, subtitle: scope, items })} className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50">
                          <span className="w-32 shrink-0 truncate text-sm font-medium text-slate-700 sm:w-40">{s}</span>
                          <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <span className="block h-full rounded-full" style={{ width: `${Math.max(1, (items.length / topStatus) * 100)}%`, background: STATUS_COLOR[s] ?? '#cbd5e1' }} />
                          </span>
                          <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900">{items.length.toLocaleString()}</span>
                          <FiChevronRight className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-slate-500" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Most active this month" subtitle="Notes and store visits by the team" />
            <div className="px-2 pb-3 pt-2">
              {!activity || !scorecards ? (
                <div className="space-y-2 p-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : activity === 'error' ? (
                <EmptyState icon={<FiUsers className="h-5 w-5" />} title="Couldn't load activity" description="Reload the page to try again." />
              ) : mostActive.length === 0 ? (
                <EmptyState icon={<FiUsers className="h-5 w-5" />} title="No activity this month" description="Notes and store visits will be counted here." />
              ) : (
                <ul>
                  {mostActive.map(p => (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">{initials(p.name)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
                        <span className="block text-xs text-slate-500">
                          {p.notes} {p.notes === 1 ? 'note' : 'notes'} · {p.visits} {p.visits === 1 ? 'visit' : 'visits'}
                        </span>
                      </span>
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
                      <Link href={`/admin/brands/${b.id}`} className="group flex items-center gap-4 rounded-xl px-3 py-3 hover:bg-slate-50">
                        <BrandAvatar name={b.title} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">{b.title}</span>
                          <span className="block text-xs text-slate-500">
                            {b.chains} {b.chains === 1 ? 'chain' : 'chains'} · {b.products} {b.products === 1 ? 'product' : 'products'}{b.lastModified ? ` · updated ${timeAgo(b.lastModified)}` : ''}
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
              {!shownNotifications ? (
                <div className="space-y-2 p-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : shownNotifications.length === 0 ? (
                <EmptyState icon={<FiMessageSquare className="h-5 w-5" />} title="All quiet" description="New comments on any scorecard will show up here." />
              ) : (
                <ul className="max-h-[420px] overflow-y-auto overscroll-contain lg:absolute lg:inset-x-2 lg:bottom-3 lg:top-2 lg:max-h-none">
                  {shownNotifications.slice(0, 40).map(n => {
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

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader
              title="Latest from the field"
              subtitle={customerName ? `Recent visits to ${customerName}` : visits ? `${visits.count.toLocaleString()} market visits logged` : undefined}
              action={<Link href="/admin/market-visits" className={btn.ghost}>All visits<FiArrowRight className="h-3.5 w-3.5" /></Link>}
            />
            <div className="p-5 pt-4">
              {!visits ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-xl" />)}</div>
              ) : visits.data.length === 0 ? (
                <EmptyState
                  icon={<FiCamera className="h-5 w-5" />}
                  title={customer ? 'No recent visits' : 'No visits yet'}
                  description="Shelf photos from store visits will appear here."
                  action={<Link href="/admin/market-visits?new=1" className={btn.primary}><FiPlus className="h-4 w-4" />Log a visit</Link>}
                />
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
      </main>

      <Drawer open={!!panel} onClose={() => setPanel(null)} title={panel ? `${panel.title} (${panel.items.length.toLocaleString()})` : ''} subtitle={panel?.subtitle}>
        {panel && (panel.items.length === 0 ? (
          <EmptyState title="Nothing here" description="Try a different brand or customer." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {panel.items.map(i => (
              <li key={i.key}>
                <Link href={i.href} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50">
                  <BrandAvatar name={i.name} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{i.title}</span>
                    <span className="block truncate text-xs text-slate-500">{i.detail}</span>
                  </span>
                  {i.note && <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500">{i.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
        ))}
      </Drawer>
    </div>
  );
}
