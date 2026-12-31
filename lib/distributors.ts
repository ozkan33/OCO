// Client-safe. Matches the free-text "Route To Market" on scorecards to the
// distributor list, and works out what each distributor carries.
import { chainKey, SCORECARD_SYSTEM_KEYS } from './chainKey';

export interface Distributor { id: string; name: string; region: string; headOffice: string }
export interface Placement { brand: string; scorecardId: string; rowId: string; retailerKey: string; retailer: string; item: string | null; status: string; own: boolean }

export const REGIONS = ['Central', 'East', 'Midwest', 'National', 'Northeast', 'Pacific Northwest', 'Rocky Mountain', 'South', 'Southeast', 'Southwest', 'West'];
export const isCarried = (p: Placement) => p.status.toLowerCase() === 'authorized';

const GENERIC = new Set(['DISTRIBUTING', 'DISTRIBUTION', 'DISTRIBUTOR', 'DISTRIBUTORS', 'DIST', 'DISTRIB', 'INC', 'LLC', 'COMPANY', 'CORP']);
function coreWords(text: string): string[] {
  const words = text.toUpperCase().replace(/['’]/g, '').split(/[^A-Z0-9]+/).filter(Boolean);
  const core = words.filter(w => !GENERIC.has(w));
  return core.length ? core : words;
}
const startsWithWords = (long: string[], short: string[]) => short.length > 0 && short.every((w, i) => long[i] === w);

// Scorecards shorten and extend names ("ROYAL", "LIPARI FOODS", "KFM DISTRIBUTING"),
// so whole leading words are enough, but only when a single distributor fits.
export function distributorNamed(text: string, list: Distributor[]): Distributor | null {
  const key = chainKey(text);
  if (!key) return null;
  const exact = list.find(d => chainKey(d.name) === key);
  if (exact) return exact;
  const words = coreWords(text);
  const named = list.map(d => ({ d, names: [d.name, ...d.name.split('/')].map(coreWords) }));
  const tiers = [
    (n: string[]) => n.join('') === words.join(''),
    (n: string[]) => startsWithWords(n, words),
    (n: string[]) => startsWithWords(words, n) && n.join('').length >= 4,
  ];
  for (const fits of tiers) {
    const found = named.filter(x => x.names.some(fits));
    if (found.length) return found.length === 1 ? found[0].d : null;
  }
  return null;
}

// A cell can name two ("Lipari/Royal"), but some names contain a slash themselves.
export function matchRoute(route: string, list: Distributor[]): { matched: Distributor[]; unmatched: string[] } {
  const text = route.trim();
  if (!text) return { matched: [], unmatched: [] };
  const whole = list.find(d => chainKey(d.name) === chainKey(text));
  const parts = whole || !/[/,;+]/.test(text) ? [text] : text.split(/[/,;+]/).map(p => p.trim()).filter(Boolean);
  const matched = new Map<string, Distributor>();
  const unmatched: string[] = [];
  for (const part of parts) {
    const d = distributorNamed(part, list);
    if (d) matched.set(d.id, d); else unmatched.push(part);
  }
  return { matched: [...matched.values()], unmatched };
}

export function buildDistribution(scorecards: any[], list: Distributor[]) {
  const byDistributor = new Map<string, Placement[]>();
  const unmatched = new Map<string, string>();
  for (const sc of scorecards) {
    const items = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
    for (const row of sc.data?.rows ?? []) {
      const retailerKey = row?.name ? chainKey(String(row.name)) : '';
      const route = String(row?.route_to_market ?? '');
      if (!retailerKey) continue;
      const found = matchRoute(route, list);
      // Some rows are distributors themselves; their statuses are what they stock.
      const self = distributorNamed(String(row.name), list);
      if (!self && !found.matched.length && !found.unmatched.length) continue;
      for (const u of found.unmatched) if (!unmatched.has(chainKey(u))) unmatched.set(chainKey(u), u);
      const base = { brand: sc.title || 'Untitled', scorecardId: String(sc.id), rowId: String(row.id), retailerKey, retailer: String(row.name).trim(), own: false };
      const placements: Placement[] = items
        .filter((c: any) => typeof row[c.key] === 'string' && row[c.key].trim())
        .map((c: any) => ({ ...base, item: String(c.name ?? c.key).trim(), status: row[c.key].trim() }));
      if (!placements.length) placements.push({ ...base, item: null, status: '' });
      const add = (d: Distributor, own: boolean) => byDistributor.set(d.id, [...(byDistributor.get(d.id) ?? []), ...placements.map(p => ({ ...p, own }))]);
      if (self) add(self, true);
      for (const d of found.matched) if (d.id !== self?.id) add(d, false);
    }
  }
  return { byDistributor, unmatched: [...unmatched.values()] };
}

export interface PlacementRow { id: string; name: string; buyer: string; review: string; own: boolean }
export interface PlacementEntry {
  key: string; name: string; region: string; href: string; addedAt: number; listed: number;
  rows: PlacementRow[]; items: { item: string; status: string; at: string; own: boolean }[];
}

// One brand's scorecard, split into the retailers and the distributors on it.
export function brandPlacement(scorecard: { id: string; title: string; data: any }, list: Distributor[]) {
  const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
  const rows = new Map<string, any>((scorecard.data?.rows ?? []).filter((r: any) => text(r?.name)).map((r: any) => [String(r.id), r]));
  const products = (scorecard.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
  const addedAt = (ids: string[]) => Math.max(0, ...ids.map(Number).filter(n => n > 1e12)); // newer rows use their creation time as id
  const toRow = (id: string, own: boolean): PlacementRow => {
    const r = rows.get(id);
    return { id, name: text(r.name), buyer: text(r.buyer), review: text(r.category_review_date), own };
  };
  const countListed = (items: PlacementEntry['items']) => new Set(items.filter(i => i.status.toLowerCase() === 'authorized').map(i => i.item)).size;

  const retailers = new Map<string, PlacementEntry>();
  for (const [id, r] of rows) {
    if (distributorNamed(text(r.name), list)) continue;
    const key = chainKey(text(r.name));
    const e = retailers.get(key) ?? { key, name: text(r.name), region: '', href: `/admin/retailers/${key}`, addedAt: 0, listed: 0, rows: [], items: [] };
    e.rows.push(toRow(id, true));
    for (const c of products) if (text(r[c.key])) e.items.push({ item: text(c.name ?? c.key), status: text(r[c.key]), at: e.name, own: true });
    retailers.set(key, e);
  }
  for (const e of retailers.values()) { e.addedAt = addedAt(e.rows.map(r => r.id)); e.listed = countListed(e.items); }

  const { byDistributor } = buildDistribution([scorecard], list);
  const distributors = list.flatMap((d): PlacementEntry[] => {
    const placements = byDistributor.get(d.id);
    if (!placements) return [];
    const own = new Map(placements.map(p => [p.rowId, p.own]));
    const ids = [...own.keys()].sort((a, b) => Number(own.get(b)) - Number(own.get(a)));
    const items = placements.filter(p => p.item).map(p => ({ item: p.item!, status: p.status, at: p.retailer, own: p.own }));
    return [{ key: d.id, name: d.name, region: d.region, href: `/admin/distributors/${d.id}`, addedAt: addedAt(ids), listed: countListed(items), rows: ids.map(id => toRow(id, own.get(id)!)), items }];
  });
  return { retailers: [...retailers.values()], distributors };
}

export function suggestDistributors(query: string, list: Distributor[], limit = 8): Distributor[] {
  const q = chainKey(query);
  if (!q) return [];
  const rank = (d: Distributor) => {
    if (chainKey(d.name).startsWith(q)) return 0;
    if (d.name.split(/[^A-Za-z0-9]+/).some(w => w && chainKey(w).startsWith(q))) return 1;
    return chainKey(d.name).includes(q) ? 2 : 3;
  };
  return list.map(d => ({ d, r: rank(d) })).filter(x => x.r < 3).sort((a, b) => a.r - b.r || a.d.name.localeCompare(b.d.name)).slice(0, limit).map(x => x.d);
}
