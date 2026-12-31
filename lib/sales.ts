// Client-safe shapes and date rules for listings, category reviews and promotions.
import { addDays, addWeeks, differenceInCalendarWeeks, format, parseISO, startOfWeek } from 'date-fns';
import { SCORECARD_SYSTEM_KEYS, chainKey } from './chainKey';
import { distributorNamed, matchRoute, type Distributor } from './distributors';
import type { Product } from './productSheet';

export interface Listing {
  scorecardId: string; brand: string; rowId: string; retailerKey: string; retailer: string;
  itemKey: string; item: string; size: string; upc: string | null; photoPath: string | null; status: string;
  srp: number | null; cost: number | null; route: { id: string | null; name: string }[];
  distCode: string; retailerCode: string;
}
export interface ListingCode { scorecard_id: string; row_id: string; item_key: string; dist_code: string; retailer_code: string }

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const price = (v: unknown) => { const t = text(v).replace(/[$,]/g, ''); return Number(t) > 0 ? Number(t) : null; };

export function buildListings(scorecards: { id: string; title: string; data: any }[], products: Product[], distributors: Distributor[], codes: ListingCode[]): Listing[] {
  const codeOf = new Map(codes.map(c => [`${c.scorecard_id}|${c.row_id}|${c.item_key}`, c]));
  const out: Listing[] = [];
  for (const sc of scorecards) {
    const items = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
    for (const row of sc.data?.rows ?? []) {
      const retailer = text(row?.name);
      // Distributors' own rows aren't retailers.
      if (!retailer || distributorNamed(retailer, distributors)) continue;
      const { matched, unmatched } = matchRoute(text(row.route_to_market), distributors);
      const route = [...matched.map(d => ({ id: d.id as string | null, name: d.name })), ...unmatched.map(name => ({ id: null, name }))];
      for (const col of items) {
        const status = text(row[col.key]);
        if (!status) continue;
        const linked = products.filter(p => p.scorecardId === sc.id && p.columnKey === col.key && p.active);
        const base = { scorecardId: sc.id, brand: sc.title || 'Untitled', rowId: String(row.id), retailerKey: chainKey(retailer), retailer, status, route };
        const code = (key: string) => codeOf.get(`${sc.id}|${row.id}|${key}`);
        for (const p of linked.length ? linked : [null]) {
          // Codes saved before the item had a product record are kept under the column.
          const c = (p && code(p.id)) ?? (linked.length <= 1 ? code(col.key) : undefined);
          out.push({
            ...base, itemKey: p?.id ?? String(col.key), item: p?.name ?? text(col.name ?? col.key), size: p?.size ?? '', upc: p?.upc ?? null, photoPath: p?.photoPath ?? null,
            srp: p?.srp ?? price(row.retail_price), cost: p?.unitCost ?? null, distCode: c?.dist_code ?? '', retailerCode: c?.retailer_code ?? '',
          });
        }
      }
    }
  }
  return out.sort((a, b) => a.retailer.localeCompare(b.retailer) || a.brand.localeCompare(b.brand) || a.item.localeCompare(b.item));
}

export interface CategoryReview {
  id: string; retailer: string; category: string; submission: string | null; meeting: string | null; reset: string | null;
  submitted: boolean; done: boolean; scorecardIds: string[]; notes: string;
  // Set when it comes from a scorecard's Category Review date and is changed there.
  row?: { scorecardId: string; rowId: string };
}
export const STAGES = ['Overdue', 'Submission due', 'Upcoming', 'Meeting ahead', 'Awaiting reset', 'Complete'] as const;
export type Stage = (typeof STAGES)[number];
export const DUE_DAYS = 14;

export const isoDay = (d: Date) => format(d, 'yyyy-MM-dd');

export function stageOf(r: CategoryReview, today: string): Stage {
  if (r.done || (r.reset && r.reset < today)) return 'Complete';
  if (r.row) return r.meeting && r.meeting < today ? 'Complete' : 'Meeting ahead';
  if (r.meeting && r.meeting < today) return 'Awaiting reset';
  if (r.submission && !r.submitted) {
    if (r.submission < today) return 'Overdue';
    return r.submission <= isoDay(addDays(parseISO(today), DUE_DAYS)) ? 'Submission due' : 'Upcoming';
  }
  return r.meeting ? 'Meeting ahead' : r.reset ? 'Awaiting reset' : 'Upcoming';
}
export const isThisWeek = (day: string | null, today: string) => {
  if (!day) return false;
  const start = startOfWeek(parseISO(today), { weekStartsOn: 1 });
  return day >= isoDay(start) && day <= isoDay(addDays(start, 6));
};
// The date someone has to act on next, for sorting.
export const nextDate = (r: CategoryReview, today: string) =>
  (!r.submitted && r.submission) || [r.meeting, r.reset].find(d => d && d >= today) || r.meeting || r.reset || '9999';

export const PROMO_TYPES = ['BOGO', 'Demo', 'Digital', 'EDLP/Ongoing', 'Endcap', 'Flyer', 'Retailer Specific', 'Rewards Program', 'Scanback', 'TPR', 'Other'];
export interface Promotion { id: string; scorecardId: string; retailer: string; type: string; items: string; offer: string; start: string; end: string; notes: string }

export interface PromoWeek { start: string; end: string; promos: { promo: Promotion; week: number; of: number }[] }
export function promosByWeek(promos: Promotion[], from: string, weeks: number, compare: (a: Promotion, b: Promotion) => number): PromoWeek[] {
  const monday = (iso: string) => startOfWeek(parseISO(iso), { weekStartsOn: 1 });
  const first = monday(from);
  return Array.from({ length: weeks }, (_, i) => {
    const startDate = addWeeks(first, i);
    const start = isoDay(startDate), end = isoDay(addDays(startDate, 6));
    return {
      start, end,
      promos: promos.filter(p => p.start <= end && p.end >= start).sort(compare).map(promo => ({
        promo,
        week: differenceInCalendarWeeks(startDate, monday(promo.start), { weekStartsOn: 1 }) + 1,
        of: differenceInCalendarWeeks(monday(promo.end), monday(promo.start), { weekStartsOn: 1 }) + 1,
      })),
    };
  }).filter(w => w.promos.length > 0);
}
