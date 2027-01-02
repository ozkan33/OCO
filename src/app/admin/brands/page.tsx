'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FiGrid, FiSearch, FiTag } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Card, EmptyState, PageHeader, btn } from '@/components/ui/kit';
import { SCORECARD_SYSTEM_KEYS } from '../../../../lib/chainKey';
import { Capability, hasCapability } from '../../../../lib/rbac';

type Brand = { id: string; name: string; chains: number; items: number; authorized: number };
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

export default function BrandsPage() {
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [canOpenScorecards, setCanOpenScorecards] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).then(d => setCanOpenScorecards(hasCapability(d?.user?.role, Capability.SCORECARD_WRITE))).catch(() => {});
    fetch('/api/scorecards', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((list: any[]) => setBrands(list.map(sc => {
        const rows = (sc.data?.rows ?? []).filter((r: any) => r?.name);
        const cols = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
        const authorized = rows.reduce((n: number, r: any) => n + cols.filter((c: any) => String(r[c.key] ?? '').toLowerCase() === 'authorized').length, 0);
        return { id: sc.id, name: sc.title || 'Untitled', chains: rows.length, items: cols.length, authorized };
      }).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setFailed(true));
  }, []);

  const shown = useMemo(() => (brands ?? []).filter(b => b.name.toLowerCase().includes(query.trim().toLowerCase())), [brands, query]);

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          title="Brands"
          description="Open a brand for its story, products, files and where it's sold."
          actions={canOpenScorecards ? <Link href="/admin/dashboard" className={`${btn.secondary} max-sm:hidden`}><FiGrid className="h-4 w-4" />All scorecards</Link> : undefined}
        />
        <label className="relative block sm:w-80">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input aria-label="Search brands" placeholder="Search brands" value={query} onChange={e => setQuery(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white !pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>
        {failed ? (
          <Card><EmptyState icon={<FiTag className="h-5 w-5" />} title="Couldn't load brands" description="Reload the page to try again." /></Card>
        ) : !brands ? (
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        ) : shown.length === 0 ? (
          <Card><EmptyState icon={<FiTag className="h-5 w-5" />} title={brands.length ? 'No brands match' : 'No brands yet'} description={brands.length ? 'Try a different search.' : 'Create a scorecard and its brand will appear here.'} /></Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map(b => (
              <Link key={b.id} href={`/admin/brands/${b.id}`} className="flex items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 transition-shadow hover:shadow-md">
                <BrandAvatar name={b.name} size={64} />
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold text-slate-900">{b.name}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{plural(b.items, 'item')} · {plural(b.chains, 'chain')}</span>
                  <span className="block text-xs font-medium text-emerald-700">{plural(b.authorized, 'placement')} authorized</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
