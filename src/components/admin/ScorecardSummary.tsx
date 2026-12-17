'use client';

import { useMemo } from 'react';
import { differenceInCalendarDays } from 'date-fns';
import { productStatusOptions } from './constants';
import BrandAvatar from './BrandAvatar';

const NON_PRODUCT = new Set(['name', 'priority', 'comments', '_delete_row']);

interface Props {
  scorecard: { name: string; columns: { key: string; isDefault?: boolean }[]; rows: Record<string, any>[] } | null;
}

// Brand-level readout above the grid: how far along this brand is, and where
// the placements sit in the pipeline. Display-only; the grid stays the editor.
export default function ScorecardSummary({ scorecard }: Props) {
  const stats = useMemo(() => {
    if (!scorecard) return null;
    const productKeys = scorecard.columns.filter(c => !c.isDefault && !NON_PRODUCT.has(c.key)).map(c => c.key);
    const rows = scorecard.rows.filter(r => r && !r.isAddRow && r.name);
    const counts: Record<string, number> = {};
    let placements = 0;
    let reviewsSoon = 0;
    for (const row of rows) {
      for (const k of productKeys) {
        const v = row[k];
        if (typeof v === 'string' && v) {
          counts[v] = (counts[v] ?? 0) + 1;
          placements++;
        }
      }
      if (row.category_review_date) {
        const d = differenceInCalendarDays(new Date(row.category_review_date), new Date());
        if (d >= 0 && d <= 30) reviewsSoon++;
      }
    }
    const authorized = Object.entries(counts).reduce((n, [s, c]) => (s.toLowerCase() === 'authorized' ? n + c : n), 0);
    return { chains: rows.length, products: productKeys.length, counts, placements, authorized, reviewsSoon };
  }, [scorecard]);

  if (!scorecard || !stats) return null;
  const pct = stats.placements ? Math.round((stats.authorized / stats.placements) * 100) : 0;
  const ordered = productStatusOptions.filter(o => stats.counts[o.value]);

  return (
    <section className="mb-4 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
        <div className="flex min-w-0 items-center gap-3 xl:w-[280px] xl:shrink-0">
          <BrandAvatar name={scorecard.name} size={44} />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">Brand scorecard</p>
            <h2 className="truncate text-lg font-semibold tracking-tight text-slate-900">{scorecard.name}</h2>
          </div>
        </div>

        <dl className="grid grid-cols-4 gap-4 xl:w-[440px] xl:shrink-0 xl:border-l xl:border-slate-100 xl:pl-5">
          {[
            { label: 'Chains', value: stats.chains },
            { label: 'Products', value: stats.products },
            { label: 'Authorized', value: `${pct}%` },
            { label: 'Reviews ≤30d', value: stats.reviewsSoon },
          ].map(k => (
            <div key={k.label}>
              <dt className="text-[11px] font-medium text-slate-500">{k.label}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{k.value}</dd>
            </div>
          ))}
        </dl>

        <div className="min-w-0 flex-1 xl:border-l xl:border-slate-100 xl:pl-5">
          {stats.placements === 0 ? (
            <p className="text-sm text-slate-500">Add a product column and set statuses to see this brand&apos;s pipeline.</p>
          ) : (
            <>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                {ordered.map(o => (
                  <div key={o.value} title={`${o.label}: ${stats.counts[o.value]}`} style={{ width: `${(stats.counts[o.value] / stats.placements) * 100}%`, background: o.color, opacity: 0.85 }} />
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {ordered.map(o => (
                  <span key={o.value} className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: o.bg, color: o.color }}>
                    {o.label}
                    <span className="tabular-nums opacity-70">{stats.counts[o.value]}</span>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
