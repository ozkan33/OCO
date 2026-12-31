// Everything the app knows about one retailer, gathered across every brand
// scorecard. A retailer is identified by chainKey(), since the same chain is
// typed differently per scorecard ("HY-VEE" / "HYVEE").
import { supabaseAdmin } from './supabaseAdmin';
import { resolveAuthorInfo } from './commentAuthors';
import { parseVisitComment, visitMatcher } from './visitComments';
import { chainKey, SCORECARD_SYSTEM_KEYS } from './chainKey';

const VISIT_LIMIT = 60;
const NOTE_LIMIT = 200;

export interface RetailerHub {
  key: string;
  name: string;
  facts: { hq: string[]; buyers: string[]; contacts: string[]; routes: string[]; storeCount: number };
  listings: { scorecardId: string; rowId: string; brand: string; product: string; status: string; retailPrice: string; route: string; buyer: string }[];
  brands: { scorecardId: string; rowId: string; brand: string }[];
  reviews: { scorecardId: string; rowId: string; brand: string; date: string; buyer: string }[];
  notes: { id: string; brand: string; scorecardId: string; rowId: string; store: string | null; text: string; author: string; at: string }[];
  visits: { id: string; photoUrl: string | null; date: string; store: string | null; note: string | null; brands: string[]; author: string | null }[];
  stores: { id: string; name: string; address: string | null; city: string | null; state: string | null }[];
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function distinct(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  return [...seen.values()];
}

export async function loadRetailerHub(key: string): Promise<RetailerHub | null> {
  const { data: scorecards, error } = await supabaseAdmin.from('user_scorecards').select('id, title, data').order('title');
  if (error) throw error;

  const hub: RetailerHub = {
    key, name: '', facts: { hq: [], buyers: [], contacts: [], routes: [], storeCount: 0 },
    listings: [], brands: [], reviews: [], notes: [], visits: [], stores: [],
  };
  const names: string[] = [];
  const rowBrand = new Map<string, string>();
  const hq: string[] = [], buyers: string[] = [], contacts: string[] = [], routes: string[] = [];

  for (const sc of scorecards ?? []) {
    const brand = sc.title || 'Untitled';
    const productCols = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
    for (const row of sc.data?.rows ?? []) {
      if (!row?.name || chainKey(String(row.name)) !== key) continue;
      const rowId = String(row.id);
      const base = { scorecardId: sc.id as string, rowId, brand };
      names.push(text(row.name));
      rowBrand.set(`${sc.id}:${rowId}`, brand);
      hub.brands.push(base);
      hq.push(text(row.hq_location)); buyers.push(text(row.buyer)); contacts.push(text(row.cmg)); routes.push(text(row.route_to_market));
      for (const col of productCols) {
        const status = text(row[col.key]);
        if (status) {
          hub.listings.push({ ...base, product: col.name ?? col.key, status, retailPrice: text(row.retail_price), route: text(row.route_to_market), buyer: text(row.buyer) });
        }
      }
      if (text(row.category_review_date)) hub.reviews.push({ ...base, date: text(row.category_review_date), buyer: text(row.buyer) });
    }
  }
  if (names.length === 0) return null;

  hub.name = names[0];
  hub.facts = { hq: distinct(hq), buyers: distinct(buyers), contacts: distinct(contacts), routes: distinct(routes), storeCount: 0 };

  const scorecardIds = [...new Set(hub.brands.map(b => b.scorecardId))];
  const rowIds = [...new Set(hub.brands.map(b => b.rowId))];
  const commentCols = 'id, scorecard_id, row_id, parent_row_id, user_id, user_email, text, market_visit_id, created_at';
  const commentQuery = (column: 'row_id' | 'parent_row_id') =>
    supabaseAdmin.from('comments').select(commentCols).in('scorecard_id', scorecardIds).in(column, rowIds)
      .order('created_at', { ascending: false }).limit(1000);

  const [chainNotes, storeNotes, ...storeResults] = await Promise.all([
    commentQuery('row_id'),
    commentQuery('parent_row_id'),
    ...distinct(names).map(n =>
      supabaseAdmin.from('chain_stores').select('id, store_name, address, city, state', { count: 'exact' })
        .ilike('chain_name', n.replace(/[\\%_]/g, m => `\\${m}`)).order('store_name').limit(1000)),
  ]);
  if (chainNotes.error) throw chainNotes.error;
  if (storeNotes.error) throw storeNotes.error;

  const byId = new Map<string, any>();
  for (const c of [...(chainNotes.data ?? []), ...(storeNotes.data ?? [])] as any[]) {
    // Row ids are only unique within a scorecard.
    if (rowBrand.has(`${c.scorecard_id}:${c.parent_row_id ?? c.row_id}`)) byId.set(c.id, c);
  }
  const comments = [...byId.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const unlinked = comments.filter(c => !c.market_visit_id).map(c => ({ c, visit: parseVisitComment(c.text) }));
  const days = [...new Set(unlinked.map(u => u.visit?.date).filter((d): d is string => !!d))];
  const visitors = [...new Set<string>(unlinked.filter(u => u.visit).map(u => u.c.user_id).filter(Boolean))];
  if (days.length && visitors.length) {
    const { data, error: vErr } = await supabaseAdmin.from('market_visits').select('id, user_id, visit_date, store_name, note, brands')
      .in('visit_date', days).in('user_id', visitors).limit(1000);
    if (vErr) throw vErr;
    const matchVisit = visitMatcher(data ?? []);
    for (const { c, visit } of unlinked) {
      if (visit) c.market_visit_id = matchVisit(c, rowBrand.get(`${c.scorecard_id}:${c.parent_row_id ?? c.row_id}`)!);
    }
  }
  const notes = comments.filter(c => !c.market_visit_id).slice(0, NOTE_LIMIT);
  const visitIds = [...new Set<string>(comments.map(c => c.market_visit_id).filter(Boolean))].slice(0, VISIT_LIMIT);

  const visits = visitIds.length
    ? await supabaseAdmin.from('market_visits').select('id, user_id, photo_url, photo_storage_path, visit_date, store_name, note, brands')
        .in('id', visitIds).order('visit_date', { ascending: false })
    : { data: [], error: null };
  if (visits.error) throw visits.error;

  const emails = new Map<string, string | null>(notes.map(c => [c.user_id, c.user_email]));
  const paths = (visits.data ?? []).map((v: any) => v.photo_storage_path).filter(Boolean);
  const [authors, signed] = await Promise.all([
    resolveAuthorInfo([...notes.map(c => c.user_id), ...(visits.data ?? []).map((v: any) => v.user_id)], emails),
    paths.length ? supabaseAdmin.storage.from('market-photos').createSignedUrls(paths, 3600) : Promise.resolve({ data: [] as any[] }),
  ]);
  const urlByPath = new Map((signed.data ?? []).map((s: any) => [s.path, s.signedUrl]));

  hub.notes = notes.map(c => ({
    id: c.id, scorecardId: c.scorecard_id, rowId: String(c.parent_row_id ?? c.row_id),
    brand: rowBrand.get(`${c.scorecard_id}:${c.parent_row_id ?? c.row_id}`)!,
    store: c.parent_row_id ? String(c.row_id) : null,
    text: parseVisitComment(c.text)?.note || c.text, author: authors.get(c.user_id)?.name ?? 'Unknown', at: c.created_at,
  }));
  hub.visits = (visits.data ?? []).map((v: any) => ({
    id: v.id, photoUrl: urlByPath.get(v.photo_storage_path) ?? v.photo_url, date: v.visit_date, store: v.store_name,
    note: v.note, brands: v.brands ?? [], author: authors.get(v.user_id)?.name ?? null,
  }));

  const stores = new Map<string, RetailerHub['stores'][number]>();
  for (const r of storeResults) {
    if (r.error) throw r.error;
    for (const s of r.data ?? []) stores.set(s.id, { id: s.id, name: s.store_name, address: s.address, city: s.city, state: s.state });
  }
  hub.stores = [...stores.values()];
  hub.facts.storeCount = Math.max(stores.size, storeResults.reduce((n, r) => n + (r.count ?? 0), 0));
  return hub;
}
