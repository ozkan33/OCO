'use client';

import { useState, useEffect, useCallback } from 'react';
import { useBrands } from '@/hooks/useBrands';
import PhotoLightbox from './PhotoLightbox';
import { FiSearch, FiCamera, FiMapPin, FiDownload, FiEdit2, FiTrash2, FiExternalLink, FiClock } from 'react-icons/fi';
import { Segmented, FilterChip, Drawer, btn } from '@/components/ui/kit';
import BrandAvatar from './BrandAvatar';

interface Visit {
  id: string;
  user_id: string;
  photo_url: string;
  visit_date: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  location_source: 'exif' | 'geolocation' | 'manual' | null;
  photo_taken_at: string | null;
  address: string | null;
  store_name: string | null;
  note: string | null;
  brands: string[];
  created_at: string;
  author?: { name: string; roleLabel: string | null } | null;
}

interface MarketVisitGalleryProps {
  refreshKey: number;
}

const SOURCE_LABEL: Record<NonNullable<Visit['location_source']>, string> = {
  exif: 'from photo',
  geolocation: 'from device',
  manual: 'from address',
};

// Format a DATE string (YYYY-MM-DD) as UTC so the rendered day matches the
// stored day regardless of the viewer's timezone.
function formatVisitDate(d: string): string {
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

function weekLabel(d: string): string {
  const day = new Date(d + 'T00:00:00Z');
  if (isNaN(day.getTime())) return 'Undated';
  const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - day.getUTCDay());
  const now = new Date();
  const thisWeek = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const diff = Math.round((thisWeek - start) / (7 * 24 * 60 * 60 * 1000));
  if (diff === 0) return 'This week';
  if (diff === 1) return 'Last week';
  const s = new Date(start);
  return `Week of ${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', year: s.getUTCFullYear() === now.getFullYear() ? undefined : 'numeric' })}`;
}

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
}

function formatPhotoTakenAt(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export default function MarketVisitGallery({ refreshKey }: MarketVisitGalleryProps) {
  const { brands } = useBrands();
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  // Brand pages link here with ?brand=.
  const [filterBrand, setFilterBrand] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('brand') ?? ''));
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Resolve the caller's id + role so we can hide edit/delete on visits they
  // don't own. Server-side authorizeMutation is still the source of truth —
  // this is UX so FSR doesn't see buttons that would just 403.
  const [me, setMe] = useState<{ id: string; role: string } | null>(null);
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d?.user) setMe({ id: d.user.id, role: (d.user.user_metadata?.role || d.user.role || '').toUpperCase() });
      })
      .catch(() => {});
  }, []);
  const canManageAny = me?.role === 'ADMIN' || me?.role === 'KEY_ACCOUNT_MANAGER';
  const [actionError, setActionError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Visit | null>(null);
  const [editForm, setEditForm] = useState({ store_name: '', address: '', visit_date: '', note: '', brands: [] as string[] });
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Debounce search input → searchQuery
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchVisits = useCallback(async (pageNum: number, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '18' });
      if (filterBrand) params.set('brand', filterBrand);
      if (filterDateFrom) params.set('date_from', filterDateFrom);
      if (filterDateTo) params.set('date_to', filterDateTo);
      if (searchQuery) params.set('search', searchQuery);

      const res = await fetch(`/api/market-visits?${params}`, { credentials: 'include' });
      if (!res.ok) throw new Error(`Failed to load visits (${res.status})`);
      const json = await res.json();

      setVisits(prev => append ? [...prev, ...json.data] : json.data);
      setTotalCount(json.count ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load visits');
    } finally {
      setLoading(false);
    }
  }, [filterBrand, filterDateFrom, filterDateTo, searchQuery]);

  // Refetch on filter change or external refresh
  useEffect(() => {
    setPage(1);
    fetchVisits(1);
  }, [fetchVisits, refreshKey]);

  const loadMore = () => {
    const next = page + 1;
    setPage(next);
    fetchVisits(next, true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this visit photo? This cannot be undone.')) return;
    setDeleting(id);
    setActionError(null);
    try {
      const res = await fetch(`/api/market-visits/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setVisits(prev => prev.filter(v => v.id !== id));
        setTotalCount(prev => prev - 1);
      } else {
        const body = await res.json().catch(() => ({}));
        setActionError(body?.error || `Failed to delete visit (${res.status})`);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete visit');
    } finally {
      setDeleting(null);
    }
  };

  const openEdit = (visit: Visit) => {
    setEditing(visit);
    setEditError(null);
    setEditForm({
      store_name: visit.store_name || '',
      address: visit.address || '',
      visit_date: visit.visit_date || '',
      note: visit.note || '',
      brands: visit.brands || [],
    });
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    setEditError(null);
    if (!editForm.visit_date || !/^\d{4}-\d{2}-\d{2}$/.test(editForm.visit_date)) {
      setEditError('Visit date is required.');
      return;
    }
    if (editForm.brands.length === 0) {
      setEditError('Select at least one brand.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/market-visits/${editing.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(editForm),
      });
      if (res.ok) {
        const updated = await res.json();
        setVisits(prev => prev.map(v => v.id === editing.id ? { ...v, ...updated } : v));
        setEditing(null);
      } else {
        const body = await res.json().catch(() => ({}));
        setEditError(body?.error || `Failed to save (${res.status})`);
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const toggleEditBrand = (brand: string) => {
    setEditForm(prev => ({
      ...prev,
      brands: prev.brands.includes(brand)
        ? prev.brands.filter(b => b !== brand)
        : [...prev.brands, brand],
    }));
  };

  const [datePreset, setDatePreset] = useState<'all' | '7' | '30' | '90' | 'custom'>('all');
  const applyPreset = (p: 'all' | '7' | '30' | '90' | 'custom') => {
    setDatePreset(p);
    if (p === 'custom') return;
    setFilterDateTo('');
    if (p === 'all') { setFilterDateFrom(''); return; }
    const d = new Date();
    d.setDate(d.getDate() - Number(p));
    setFilterDateFrom(d.toISOString().split('T')[0]);
  };

  const clearFilters = () => {
    setFilterBrand('');
    applyPreset('all');
    setSearchInput('');
  };

  const hasFilters = filterBrand || filterDateFrom || filterDateTo || searchQuery;
  const hasMore = visits.length < totalCount;
  const groups: { label: string; items: Visit[] }[] = [];
  for (const v of visits) {
    const label = weekLabel(v.visit_date);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(v);
    else groups.push({ label, items: [v] });
  }
  const selected = selectedId ? visits.find(v => v.id === selectedId) ?? null : null;
  const canManage = (v: Visit) => canManageAny || v.user_id === me?.id;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1 min-w-[220px]">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            placeholder="Search store, note or address"
            aria-label="Search visits"
            className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm shadow-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterBrand}
            onChange={e => setFilterBrand(e.target.value)}
            aria-label="Filter by brand"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
          >
            <option value="">All brands</option>
            {brands.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <Segmented
            value={datePreset}
            onChange={applyPreset}
            options={[
              { value: 'all', label: 'All time' },
              { value: '7', label: '7d' },
              { value: '30', label: '30d' },
              { value: '90', label: '90d' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
        </div>
      </div>
      {datePreset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <input type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} aria-label="From date" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 outline-none focus:border-blue-400" />
          <span>to</span>
          <input type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} aria-label="To date" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 outline-none focus:border-blue-400" />
        </div>
      )}
      <div className="flex min-h-[28px] flex-wrap items-center gap-2">
        {!loading && !error && (
          <p className="mr-1 text-sm text-slate-500">
            <span className="font-semibold text-slate-900 tabular-nums">{totalCount.toLocaleString()}</span> visit{totalCount === 1 ? '' : 's'}
          </p>
        )}
        {filterBrand && <FilterChip label={filterBrand} onClear={() => setFilterBrand('')} />}
        {datePreset !== 'all' && (filterDateFrom || filterDateTo) && (
          <FilterChip
            label={datePreset === 'custom' ? `${filterDateFrom || '…'} → ${filterDateTo || 'today'}` : `Last ${datePreset} days`}
            onClear={() => applyPreset('all')}
          />
        )}
        {searchQuery && <FilterChip label={`“${searchQuery}”`} onClear={() => setSearchInput('')} />}
        {hasFilters && (
          <button onClick={clearFilters} className="text-xs font-medium text-slate-500 hover:text-slate-800">Clear all</button>
        )}
      </div>

      {/* Load error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between">
          <p className="text-sm text-red-700">{error}</p>
          <button
            onClick={() => fetchVisits(1)}
            className="text-sm font-medium text-red-600 hover:text-red-800 underline ml-4"
          >
            Retry
          </button>
        </div>
      )}

      {/* Action error (delete failures) */}
      {actionError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center justify-between">
          <p className="text-sm text-red-700">{actionError}</p>
          <button
            onClick={() => setActionError(null)}
            className="text-sm text-red-600 hover:text-red-800 ml-4"
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      )}

      {/* Gallery grid */}
      {loading && visits.length === 0 ? (
        <div className="text-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-400 mx-auto mb-3" />
          <p className="text-sm text-gray-400">Loading visits...</p>
        </div>
      ) : visits.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-gray-200">
          <svg className="mx-auto h-12 w-12 text-gray-300 mb-3" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Z" />
          </svg>
          <p className="text-gray-500 font-medium">{hasFilters ? 'No visits match these filters' : 'No market visits yet'}</p>
          <p className="text-sm text-gray-400 mt-1">{hasFilters ? 'Try a different filter or clear them.' : 'Use “New visit” to upload your first shelf photo.'}</p>
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(group => (
            <section key={`${group.label}-${group.items[0].id}`}>
              <div className="mb-3 flex items-baseline gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{group.label}</h3>
                <span className="text-xs text-slate-400">{group.items.length} {group.items.length === 1 ? 'visit' : 'visits'}</span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {group.items.map(visit => (
                  <button
                    key={visit.id}
                    type="button"
                    onClick={() => setSelectedId(visit.id)}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:border-slate-300 [@media(hover:hover)]:hover:shadow-md"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      {visit.photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed URLs from a private bucket
                        <img
                          src={visit.photo_url}
                          alt={visit.store_name || 'Visit photo'}
                          className="h-full w-full object-cover transition-transform duration-300 [@media(hover:hover)]:group-hover:scale-[1.03]"
                          loading="lazy"
                        />
                      ) : (
                        <div className="grid h-full place-items-center text-slate-300"><FiCamera className="h-8 w-8" /></div>
                      )}
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur">
                        {new Date(visit.visit_date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                      <p className="truncate text-sm font-semibold text-slate-900">{visit.store_name || 'Store visit'}</p>
                      {visit.address && (
                        <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                          <FiMapPin className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate">{visit.address}</span>
                        </p>
                      )}
                      <p className={`line-clamp-2 min-h-[2.5rem] text-[13px] leading-5 ${visit.note ? 'text-slate-700' : 'italic text-slate-400'}`}>
                        {visit.note || 'No note added'}
                      </p>
                      <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-2.5">
                        {visit.author ? (
                          <>
                            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{initialsOf(visit.author.name)}</span>
                            <span className="min-w-0 truncate text-xs font-medium text-slate-700">{visit.author.name}</span>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">Unknown author</span>
                        )}
                        <span className="ml-auto flex shrink-0 items-center -space-x-1.5">
                          {visit.brands.slice(0, 3).map(b => (
                            <span key={b} title={b} className="rounded-lg ring-2 ring-white"><BrandAvatar name={b} size={22} /></span>
                          ))}
                          {visit.brands.length > 3 && (
                            <span className="grid h-[22px] min-w-[22px] place-items-center rounded-lg bg-slate-100 px-1 text-[10px] font-semibold text-slate-600 ring-2 ring-white">+{visit.brands.length - 3}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Load more */}
      {hasMore && !loading && (
        <div className="text-center pt-2">
          <button onClick={loadMore} className={btn.secondary}>
            Load more visits
            <span className="text-slate-400 tabular-nums">· {totalCount - visits.length} left</span>
          </button>
        </div>
      )}

      <Drawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected?.store_name || 'Store visit'}
        subtitle={selected ? new Date(selected.visit_date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : undefined}
        width={540}
      >
        {selected && (() => {
          const v = selected;
          const hasCoords = v.latitude !== null && v.longitude !== null;
          const mapsUrl = hasCoords
            ? `https://www.google.com/maps/search/?api=1&query=${v.latitude},${v.longitude}`
            : v.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}` : null;
          const sourceLabel = v.location_source ? SOURCE_LABEL[v.location_source] : null;
          return (
            <div className="space-y-5">
              {v.photo_url && (
                <button
                  type="button"
                  onClick={() => setLightbox({ src: v.photo_url, alt: v.store_name || 'Visit photo' })}
                  className="block aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  aria-label="View full size photo"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed URLs from a private bucket */}
                  <img src={v.photo_url} alt={v.store_name || 'Visit photo'} className="h-full w-full object-cover" />
                </button>
              )}
              <div className="flex flex-wrap gap-2">
                {v.photo_url && (
                  <a
                    href={v.photo_url}
                    download={`${(v.store_name || 'visit').replace(/[^a-zA-Z0-9_-]/g, '_')}_${v.visit_date}.jpg`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FiDownload className="h-3.5 w-3.5" /> Download
                  </a>
                )}
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FiExternalLink className="h-3.5 w-3.5" /> Open in Maps
                  </a>
                )}
                {canManage(v) && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setSelectedId(null); openEdit(v); }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FiEdit2 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(v.id)}
                      disabled={deleting === v.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" /> {deleting === v.id ? 'Deleting...' : 'Delete'}
                    </button>
                  </>
                )}
              </div>
              <dl className="space-y-2.5 text-sm">
                {v.address && (
                  <div className="flex gap-2.5">
                    <FiMapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <dd className="text-slate-700">
                      {v.address}
                      {sourceLabel && (
                        <span className="block text-xs text-slate-400">
                          Location {sourceLabel}
                          {v.location_source === 'geolocation' && v.accuracy_m != null && ` (±${Math.round(v.accuracy_m)}m)`}
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {v.photo_taken_at && (
                  <div className="flex gap-2.5">
                    <FiClock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <dd className="text-slate-700">Photo taken {formatPhotoTakenAt(v.photo_taken_at)}</dd>
                  </div>
                )}
                {v.author && (
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{initialsOf(v.author.name)}</span>
                    <dd className="text-slate-700">
                      <span className="font-medium text-slate-900">{v.author.name}</span>
                      {v.author.roleLabel && <span className="text-slate-500"> · {v.author.roleLabel}</span>}
                    </dd>
                  </div>
                )}
              </dl>
              {v.brands.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Brands on shelf</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {v.brands.map(b => (
                      <span key={b} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pl-0.5 pr-2.5 text-xs font-medium text-slate-700">
                        <BrandAvatar name={b} size={20} className="!rounded-full" />
                        {b}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {v.note && (
                <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Visit note</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{v.note}</p>
                </div>
              )}
            </div>
          );
        })()}
      </Drawer>

      {/* Lightbox */}
      {lightbox && (
        <PhotoLightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />
      )}

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">Edit Visit</h2>
              <button onClick={() => setEditing(null)} className="text-gray-400 hover:text-gray-600 text-xl" aria-label="Close">&times;</button>
            </div>
            <div className="px-6 py-5 space-y-4">
              {/* Photo preview */}
              <div className="rounded-lg overflow-hidden bg-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={editing.photo_url} alt="Visit" className="w-full h-40 object-cover" />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Store Name</label>
                  <input type="text" value={editForm.store_name} onChange={e => setEditForm(f => ({ ...f, store_name: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none" placeholder="Store name" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Visit Date *</label>
                  <input type="date" required value={editForm.visit_date} onChange={e => setEditForm(f => ({ ...f, visit_date: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                <input type="text" value={editForm.address} onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none" placeholder="Store address" />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Note</label>
                <textarea value={editForm.note} onChange={e => setEditForm(f => ({ ...f, note: e.target.value }))} rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none resize-none" placeholder="Shelf position, stock level..." />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Brands *</label>
                <div className="flex flex-wrap gap-1.5">
                  {brands.map(b => (
                    <button key={b} type="button" onClick={() => toggleEditBrand(b)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${editForm.brands.includes(b) ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-600 border-gray-300 hover:border-amber-400'}`}>
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              {editError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">{editError}</div>
              )}

              <div className="flex gap-3 pt-2">
                <button onClick={() => setEditing(null)} className="flex-1 py-2.5 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">Cancel</button>
                <button onClick={handleSaveEdit} disabled={saving} className="flex-1 py-2.5 text-sm font-semibold text-white bg-amber-500 rounded-lg hover:bg-amber-600 disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
