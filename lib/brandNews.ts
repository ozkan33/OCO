// Works out what changed on a scorecard by comparing its saved versions.
import { SCORECARD_SYSTEM_KEYS } from './chainKey';

export type NewsKind = 'update' | 'status' | 'item' | 'retailer' | 'note' | 'file' | 'visit' | 'product' | 'promotion';
export interface NewsItem { id: string; kind: NewsKind; at: string; title: string; detail?: string; by?: string | null; status?: string; canDelete?: boolean }
export interface Version { at: string; data: any }

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const itemsOf = (d: any) => new Map<string, string>((d?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key)).map((c: any) => [String(c.key), text(c.name ?? c.key)]));
const rowsOf = (d: any) => new Map<string, any>((d?.rows ?? []).filter((r: any) => text(r?.name)).map((r: any) => [String(r.id), r]));

// versions: oldest first; the first is only the starting point.
export function scorecardNews(versions: Version[]): NewsItem[] {
  const cells = new Map<string, { at: string; day: string; from: string; to: string; item: string; retailer: string }>();
  const out: NewsItem[] = [];
  for (let i = 1; i < versions.length; i++) {
    const before = versions[i - 1].data, { at, data: after } = versions[i];
    const oldItems = itemsOf(before), newItems = itemsOf(after), oldRows = rowsOf(before), newRows = rowsOf(after);
    // A save that lost the whole table and got it back isn't news.
    if (!oldRows.size) continue;
    const day = at.slice(0, 10);
    for (const [key, name] of newItems) {
      // Renaming an item changes its key, so an item is new only when none went away.
      if (!oldItems.has(key) && newItems.size > oldItems.size) out.push({ id: `item-${key}-${at}`, kind: 'item', at, title: `${name} added to the scorecard` });
    }
    for (const [id, row] of newRows) {
      const old = oldRows.get(id);
      if (!old) out.push({ id: `row-${id}-${at}`, kind: 'retailer', at, title: `${text(row.name)} added to the scorecard` });
      for (const [key, item] of newItems) {
        if (!oldItems.has(key)) continue;
        const from = text(old?.[key]), to = text(row[key]);
        if (from === to) continue;
        const k = `${day}|${id}|${key}`;
        cells.set(k, { at, day, from: cells.get(k)?.from ?? from, to, item, retailer: text(row.name) });
      }
    }
  }
  const groups = new Map<string, { at: string; item: string; to: string; places: string[] }>();
  for (const c of cells.values()) {
    if (!c.to || c.from === c.to) continue;
    const k = `${c.day}|${c.item}|${c.to}`;
    const g = groups.get(k) ?? { at: c.at, item: c.item, to: c.to, places: [] };
    g.places.push(c.from ? `${c.retailer} (was ${c.from})` : c.retailer);
    if (c.at > g.at) g.at = c.at;
    groups.set(k, g);
  }
  for (const [k, g] of groups) out.push({ id: `status-${k}`, kind: 'status', at: g.at, status: g.to, title: `${g.item}: ${g.to}`, detail: g.places.sort().join(', ') });
  return out;
}
