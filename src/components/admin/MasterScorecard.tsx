import React, { useState, useEffect, useCallback, useRef } from 'react';
import { FaSortUp, FaSortDown, FaSort, FaChevronDown, FaChevronRight } from 'react-icons/fa';
import { FiSearch, FiRefreshCw } from 'react-icons/fi';
import BrandAvatar from './BrandAvatar';
import { Segmented } from '@/components/ui/kit';
import { toast } from 'sonner';

interface ProductDetail {
  name: string;
  status: string;
  inherited?: boolean;
}

interface StoreDetail {
  name: string;
  location?: string;
  products: ProductDetail[];
  authorized: number;
  total: number;
  percentage: number | null;
}

interface BrandCell {
  authorized: number;
  total: number;
  percentage: number;
  products: ProductDetail[];
  stores?: StoreDetail[];
  storeAuthorized?: number;
  storeTotal?: number;
}

interface PivotRow {
  retailer: string;
  brands: Record<string, BrandCell>;
}

interface PivotData {
  brands: string[];
  pivotRows: PivotRow[];
  lastUpdated: string;
}

interface MasterScorecardProps {
  /** Override the API endpoint (e.g. "/api/portal/master-scorecard" for brand users) */
  apiUrl?: string;
  /** Fill a flex-column parent so the table is the only thing that scrolls. */
  fillHeight?: boolean;
  onCustomerClick?: (customerId: string) => void;
  selectedScorecardId?: string;
  availableScorecards?: { id: string; title: string }[];
}

type SortDir = 'asc' | 'desc' | null;

const STATUS_COLORS: Record<string, { bg: string; text: string; dot: string }> = {
  'Authorized':       { bg: '#e6f4ea', text: '#14532d', dot: '#16a34a' },
  'In Process':       { bg: '#e0e7ff', text: '#1e3a8a', dot: '#3b82f6' },
  'Buyer Passed':     { bg: '#fee2e2', text: '#991b1b', dot: '#ef4444' },
  'Presented':        { bg: '#ede9fe', text: '#6d28d9', dot: '#8b5cf6' },
  'Discontinued':     { bg: '#f3f4f6', text: '#374151', dot: '#6b7280' },
  'Meeting Secured':  { bg: '#fff7ed', text: '#b45309', dot: '#f59e0b' },
  'On Hold':          { bg: '#fdf2f8', text: '#be185d', dot: '#ec4899' },
  'Category Review':  { bg: '#f0fdfa', text: '#0f766e', dot: '#14b8a6' },
  'Open Review':      { bg: '#e0f2fe', text: '#0369a1', dot: '#0ea5e9' },
  'In/Out':           { bg: '#fef9c3', text: '#92400e', dot: '#eab308' },
};

// 0% means "carried, nothing authorized yet" — neutral, not an alarm.
function getCellColor(pct: number): string {
  if (pct === 0) return 'bg-slate-100 text-slate-500';
  if (pct >= 80) return 'bg-green-100 text-green-800';
  if (pct >= 50) return 'bg-yellow-100 text-yellow-800';
  if (pct >= 25) return 'bg-orange-100 text-orange-800';
  return 'bg-red-100 text-red-800';
}

// Heat shading for the pivot: full coverage is the strongest tone so the eye
// lands on wins and gaps, not on the neutral middle.
function heatClass(pct: number): string {
  if (pct === 0) return 'bg-slate-50 text-slate-400';
  if (pct >= 100) return 'bg-emerald-500 text-white';
  if (pct >= 80) return 'bg-emerald-50 text-emerald-700';
  if (pct >= 50) return 'bg-amber-50 text-amber-700';
  if (pct >= 25) return 'bg-orange-50 text-orange-700';
  return 'bg-rose-50 text-rose-700';
}

export default function MasterScorecard({ apiUrl = '/api/master-scorecard', fillHeight, onCustomerClick }: MasterScorecardProps) {
  const [data, setData] = useState<PivotData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sorting
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>(null);

  const [query, setQuery] = useState('');
  const [view, setView] = useState<'all' | 'gaps' | 'full'>('all');

  // Expanded rows — track which retailer rows are expanded
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  // Column resize
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const resizing = useRef<{ col: string; startX: number; startW: number } | null>(null);

  const DEFAULT_COL_W = 160;
  const RETAILER_COL_W = 240;

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(apiUrl, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch master scorecard data');
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      toast.error('Failed to load master scorecard data');
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleRefresh = () => { fetchData(); toast.success('Master scorecard refreshed'); };

  // ── Sorting ──
  const handleSort = (col: string) => {
    if (sortCol === col) {
      if (sortDir === 'asc') setSortDir('desc');
      else { setSortCol(null); setSortDir(null); }
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const getSortedRows = (rows: PivotRow[]): PivotRow[] => {
    if (!sortCol || !sortDir) return rows;
    return [...rows].sort((a, b) => {
      let aVal: number | string, bVal: number | string;
      if (sortCol === '__retailer') {
        aVal = a.retailer.toLowerCase();
        bVal = b.retailer.toLowerCase();
      } else {
        aVal = a.brands[sortCol]?.percentage ?? -1;
        bVal = b.brands[sortCol]?.percentage ?? -1;
      }
      if (aVal < bVal) return sortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  };

  const SortIcon = ({ col }: { col: string }) => {
    if (sortCol !== col) return <FaSort className="w-3 h-3 text-slate-300" />;
    if (sortDir === 'asc') return <FaSortUp className="w-3 h-3 text-blue-600" />;
    return <FaSortDown className="w-3 h-3 text-blue-600" />;
  };

  // ── Row expand ──
  const toggleRow = (retailer: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(retailer)) next.delete(retailer); else next.add(retailer);
      return next;
    });
  };

  // ── Column resize ──
  const onResizeStart = (col: string, e: React.MouseEvent) => {
    e.preventDefault();
    const startW = colWidths[col] || DEFAULT_COL_W;
    resizing.current = { col, startX: e.clientX, startW };
    const onMove = (ev: MouseEvent) => {
      if (!resizing.current) return;
      setColWidths(prev => ({ ...prev, [resizing.current!.col]: Math.max(80, resizing.current!.startW + ev.clientX - resizing.current!.startX) }));
    };
    const onUp = () => { resizing.current = null; document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  // ── States ──
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-[92px] animate-pulse rounded-2xl border border-slate-200/80 bg-white" />
        <div className="h-[420px] animate-pulse rounded-2xl border border-slate-200/80 bg-white" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center">
        <p className="text-sm font-semibold text-slate-800">Couldn&apos;t load the Master Scorecard</p>
        <p className="text-xs text-slate-500">{error}</p>
        <button onClick={handleRefresh} className="mt-1 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800">Try again</button>
      </div>
    );
  }
  if (!data || data.brands.length === 0 || data.pivotRows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center">
        <p className="text-sm font-semibold text-slate-800">Nothing to compare yet</p>
        <p className="mt-1 max-w-sm text-xs text-slate-500">Add product columns to a brand scorecard and set a status for each chain. Brands will line up here side by side.</p>
      </div>
    );
  }

  const { brands } = data;
  const q = query.trim().toLowerCase();
  const filteredRows = data.pivotRows.filter(r => {
    if (q && !r.retailer.toLowerCase().includes(q)) return false;
    const cells = Object.values(r.brands);
    if (view === 'gaps') return cells.some(c => c.percentage < 100);
    if (view === 'full') return cells.length > 0 && cells.every(c => c.percentage === 100);
    return true;
  });
  const sortedRows = getSortedRows(filteredRows);

  let totalAuth = 0;
  let totalPlacements = 0;
  let fullChains = 0;
  for (const r of data.pivotRows) {
    const cells = Object.values(r.brands);
    for (const c of cells) { totalAuth += c.authorized; totalPlacements += c.total; }
    if (cells.length > 0 && cells.every(c => c.percentage === 100)) fullChains++;
  }
  const coverage = totalPlacements ? Math.round((totalAuth / totalPlacements) * 100) : 0;

  return (
    <div className={fillHeight ? 'flex min-h-0 flex-1 flex-col gap-4' : 'space-y-4'}>
      <section className="shrink-0 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-center">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0 lg:w-[240px] lg:shrink-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">All brands</p>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">Master Scorecard</h2>
              <p className="text-xs text-slate-500">Updated {new Date(data.lastUpdated).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
            </div>
            <dl className="grid grid-cols-4 gap-5 lg:border-l lg:border-slate-100 lg:pl-5">
              {[
                { label: 'Brands', value: brands.length },
                { label: 'Chains', value: data.pivotRows.length },
                { label: 'Coverage', value: `${coverage}%` },
                { label: 'Fully authorized', value: fullChains },
              ].map(k => (
                <div key={k.label}>
                  <dt className="whitespace-nowrap text-[11px] font-medium text-slate-500">{k.label}</dt>
                  <dd className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{k.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-2 2xl:justify-end">
            <div className="relative min-w-[200px] flex-1 2xl:max-w-xs">
              <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Find a chain"
                aria-label="Find a chain"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              />
            </div>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'all', label: 'All' },
                { value: 'gaps', label: 'Has gaps' },
                { value: 'full', label: 'Fully authorized' },
              ]}
            />
            <button onClick={handleRefresh} aria-label="Refresh" title="Refresh" className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-800">
              <FiRefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
          {[
            { cls: 'bg-emerald-500', label: '100%' },
            { cls: 'bg-emerald-100', label: '80–99%' },
            { cls: 'bg-amber-100', label: '50–79%' },
            { cls: 'bg-orange-100', label: '25–49%' },
            { cls: 'bg-rose-100', label: '1–24%' },
            { cls: 'bg-slate-100', label: '0%' },
          ].map(l => (
            <span key={l.label} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded ${l.cls}`} />{l.label}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="text-slate-300">·</span>Not carried</span>
          <span className="inline-flex items-center gap-1.5"><span className="rounded border border-dashed border-slate-400 px-1 text-[9px]">dashed</span>Store status inherited from chain</span>
          <span className="ml-auto hidden text-slate-400 lg:inline">Click a chain for products and stores · click a brand to sort · drag edges to resize</span>
        </div>
      </section>

      <div className="overflow-auto rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]" style={{ maxHeight: fillHeight ? undefined : 'calc(100dvh - 300px)', minHeight: 320 }}>
        <table className="border-separate border-spacing-0" style={{ minWidth: '100%' }}>
          <thead>
            <tr>
              <th
                className="sticky left-0 top-0 z-30 cursor-pointer border-b border-slate-200 bg-white px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 hover:bg-slate-50"
                style={{ width: RETAILER_COL_W, minWidth: RETAILER_COL_W }}
                onClick={() => handleSort('__retailer')}
              >
                <div className="flex items-center gap-1.5">
                  Chain
                  <span className="text-slate-300">({sortedRows.length})</span>
                  <SortIcon col="__retailer" />
                </div>
              </th>
              {brands.map(brand => (
                <th
                  key={brand}
                  className="group sticky top-0 z-20 cursor-pointer border-b border-slate-200 bg-white px-2 py-2.5 hover:bg-slate-50"
                  style={{ width: colWidths[brand] || DEFAULT_COL_W, minWidth: 96 }}
                  onClick={() => handleSort(brand)}
                  title={`Sort by ${brand}`}
                >
                  <div className="flex flex-col items-center gap-1.5">
                    <BrandAvatar name={brand} size={28} />
                    <span className="flex max-w-full items-center gap-1">
                      <span className="truncate text-[11px] font-semibold text-slate-700">{brand}</span>
                      <SortIcon col={brand} />
                    </span>
                  </div>
                  <div
                    className="absolute bottom-0 right-0 top-0 w-1.5 cursor-col-resize opacity-0 transition-opacity hover:bg-blue-400 group-hover:opacity-100"
                    onMouseDown={(e) => { e.stopPropagation(); onResizeStart(brand, e); }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 && (
              <tr><td colSpan={brands.length + 1} className="px-6 py-12 text-center text-sm text-slate-500">No chains match.</td></tr>
            )}
            {sortedRows.map(row => {
              const isExpanded = expandedRows.has(row.retailer);
              return (
                <React.Fragment key={row.retailer}>
                  {/* Summary row */}
                  <tr className="group/row cursor-pointer" onClick={() => toggleRow(row.retailer)}>
                    <td
                      className={`sticky left-0 z-10 border-b border-slate-100 px-4 py-2 text-sm font-medium text-slate-900 ${isExpanded ? 'bg-blue-50/60' : 'bg-white group-hover/row:bg-slate-50'}`}
                      style={{ maxWidth: RETAILER_COL_W }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {isExpanded
                          ? <FaChevronDown className="h-3 w-3 shrink-0 text-blue-500" />
                          : <FaChevronRight className="h-3 w-3 shrink-0 text-slate-300" />
                        }
                        <BrandAvatar name={row.retailer} size={22} />
                        <span className="truncate" title={row.retailer}>{row.retailer}</span>
                      </div>
                    </td>
                    {brands.map(brand => {
                      const cell = row.brands[brand];
                      if (!cell) {
                        return <td key={brand} className="border-b border-slate-100 px-2 py-1.5 text-center group-hover/row:bg-slate-50/60"><span className="text-slate-300">·</span></td>;
                      }
                      return (
                        <td key={brand} className="border-b border-slate-100 px-2 py-1.5 text-center group-hover/row:bg-slate-50/60">
                          <div
                            className={`mx-auto flex max-w-[120px] flex-col items-center rounded-lg px-2 py-1 leading-tight ${heatClass(cell.percentage)}`}
                            title={`${brand} at ${row.retailer}: ${cell.authorized} of ${cell.total} authorized`}
                          >
                            <span className="text-[13px] font-semibold tabular-nums">{cell.percentage}%</span>
                            <span className="text-[10px] tabular-nums opacity-75">{cell.authorized}/{cell.total}</span>
                          </div>
                        </td>
                      );
                    })}
                  </tr>

                  {/* Expanded detail row — product- and store-level breakdown */}
                  {isExpanded && (
                    <tr className="bg-slate-50/70">
                      <td className="sticky left-0 z-10 border-b border-slate-100 bg-slate-50 px-4 py-2" />
                      {brands.map(brand => {
                        const cell = row.brands[brand];
                        if (!cell || ((!cell.products || cell.products.length === 0) && (!cell.stores || cell.stores.length === 0))) {
                          return <td key={brand} className="border-b border-slate-100 px-3 py-2" />;
                        }
                        const stores = cell.stores || [];
                        return (
                          <td key={brand} className="border-b border-slate-100 px-3 py-2 align-top">
                            <div className="flex flex-col gap-2">
                              {cell.products && cell.products.length > 0 && (
                                <div className="flex flex-col gap-1">
                                  {cell.products.map((p, i) => {
                                    const sc = STATUS_COLORS[p.status] || { bg: '#f3f4f6', text: '#374151', dot: '#6b7280' };
                                    return (
                                      <div key={i} className="flex items-center gap-1.5 text-xs">
                                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: sc.dot }} />
                                        <span className="font-medium text-slate-700 truncate">{p.name}</span>
                                        <span className="ml-auto px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap" style={{ background: sc.bg, color: sc.text }}>
                                          {p.status}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {stores.length > 0 && (
                                <div className="border-t border-slate-200 pt-2 flex flex-col gap-1.5">
                                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                                    <span>Stores ({stores.length})</span>
                                    {typeof cell.storeAuthorized === 'number' && typeof cell.storeTotal === 'number' && cell.storeTotal > 0 && (
                                      <span className="text-slate-400 normal-case tracking-normal">
                                        {cell.storeAuthorized}/{cell.storeTotal} authorized
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-col gap-1">
                                    {stores.map((s, i) => (
                                      <div key={i} className="rounded border border-slate-200 bg-white px-2 py-1.5">
                                        <div className="flex items-center justify-between gap-2 mb-0.5">
                                          <div className="min-w-0 flex-1">
                                            <div className="text-[11px] font-semibold text-slate-800 truncate" title={s.name}>{s.name}</div>
                                            {s.location && (
                                              <div className="text-[10px] text-slate-400 truncate">{s.location}</div>
                                            )}
                                          </div>
                                          {s.percentage === null ? (
                                            <span
                                              className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold flex-shrink-0 bg-slate-50 text-slate-400 border border-dashed border-slate-300"
                                              title="No per-store authorizations recorded. Product statuses shown below are inherited from the chain."
                                            >
                                              &mdash;
                                            </span>
                                          ) : (
                                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold flex-shrink-0 ${getCellColor(s.percentage)}`}>
                                              {s.percentage}%
                                              <span className="ml-1 font-normal opacity-75">({s.authorized}/{s.total})</span>
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap gap-1 mt-1">
                                          {s.products.map((p, j) => {
                                            const sc = STATUS_COLORS[p.status] || { bg: '#f3f4f6', text: '#374151', dot: '#6b7280' };
                                            // Inherited chips render as outline-only with a dashed border
                                            // so the admin can tell at a glance which statuses are real
                                            // per-store data vs. guessed from the chain row.
                                            const inheritedStyle = p.inherited
                                              ? { background: 'transparent', color: sc.text, borderColor: sc.dot }
                                              : { background: sc.bg, color: sc.text, borderColor: 'transparent' };
                                            return (
                                              <span
                                                key={j}
                                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${p.inherited ? 'border-dashed opacity-80' : ''}`}
                                                style={inheritedStyle}
                                                title={p.inherited
                                                  ? `${p.name}: ${p.status} (inherited from chain — no per-store status set)`
                                                  : `${p.name}: ${p.status}`}
                                              >
                                                <span className="w-1 h-1 rounded-full" style={{ background: sc.dot }} />
                                                {p.name}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

    </div>
  );
}
