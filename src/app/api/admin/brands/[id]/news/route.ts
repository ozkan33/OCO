import { NextResponse } from 'next/server';
import { z } from 'zod';
import { format, parseISO } from 'date-fns';
import { supabaseAdmin } from '../../../../../../../lib/supabaseAdmin';
import { canManageAny, handleTaskRoute } from '../../../../../../../lib/tasks';
import { isMissing, requireBrand } from '../../../../../../../lib/brandPageServer';
import { resolveAuthorInfo } from '../../../../../../../lib/commentAuthors';
import { parseVisitComment } from '../../../../../../../lib/visitComments';
import { scorecardNews, type NewsItem } from '../../../../../../../lib/brandNews';

type Ctx = { params: Promise<{ id: string }> };
const DAYS = 30;
const MAX_VERSIONS = 120;
const PAGE = 20;

// Saved versions carry every store, so they're read a few at a time.
async function loadVersions(id: string, since: string) {
  const history = () => supabaseAdmin.from('scorecard_history').select('created_at, columns:data->columns, rows:data->rows').eq('scorecard_id', id);
  const versions: { at: string; data: any }[] = [];
  for (let from = 0; from < MAX_VERSIONS; from += PAGE) {
    const { data, error } = await history().gte('created_at', since).order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    if (error) throw error;
    versions.push(...(data as any[]).map(v => ({ at: v.created_at, data: { columns: v.columns, rows: v.rows } })));
    if (data.length < PAGE) break;
  }
  if (versions.length < MAX_VERSIONS) {
    const { data, error } = await history().lt('created_at', since).order('created_at', { ascending: false }).limit(1);
    if (error) throw error;
    for (const v of data as any[]) versions.push({ at: v.created_at, data: { columns: v.columns, rows: v.rows } });
  }
  return versions.reverse();
}

export async function GET(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const brand = await requireBrand(request, (await params).id, 'view');
    const canDelete = canManageAny(brand.actor);
    const { id, title } = brand;
    const since = new Date(Date.now() - DAYS * 86400000).toISOString();
    const recent = (table: string, columns: string) =>
      supabaseAdmin.from(table).select(columns).eq('scorecard_id', id).gte('created_at', since).order('created_at', { ascending: false }).limit(200);

    const [versions, updates, notes, files, products, promos, visits] = await Promise.all([
      loadVersions(id, since),
      recent('brand_updates', 'id, text, created_by, created_at'),
      recent('comments', 'id, row_id, parent_row_id, user_id, user_email, text, market_visit_id, created_at'),
      recent('brand_files', 'id, name, uploaded_by, created_at'),
      recent('products', 'id, name, size, created_at'),
      recent('promotions', 'id, retailer, type, start_date, end_date, created_by, created_at'),
      supabaseAdmin.from('market_visits').select('id, store_name, visit_date, created_at').contains('brands', [title]).gte('created_at', since).order('created_at', { ascending: false }).limit(200),
    ]);
    for (const r of [updates, files, promos]) if (r.error && !isMissing(r.error)) throw r.error;
    for (const r of [notes, products, visits]) if (r.error) throw r.error;

    const rowName = new Map<string, string>((brand.data.rows ?? []).map((r: any) => [String(r.id), String(r.name ?? '').trim()]));
    const realNotes = ((notes.data ?? []) as any[]).filter(n => !n.market_visit_id && !parseVisitComment(n.text));
    const rows = (r: { data: unknown }) => (r.data ?? []) as any[];
    const authors = await resolveAuthorInfo(
      [...rows(updates).map(u => u.created_by), ...realNotes.map(n => n.user_id), ...rows(files).map(f => f.uploaded_by), ...rows(promos).map(p => p.created_by)],
      new Map(realNotes.map(n => [n.user_id, n.user_email])),
    );
    const by = (u: string | null) => (u ? authors.get(u)?.name ?? null : null);

    const visitDays = new Map<string, any[]>();
    for (const v of rows(visits)) visitDays.set(v.visit_date, [...(visitDays.get(v.visit_date) ?? []), v]);

    const items: NewsItem[] = [
      ...scorecardNews(versions),
      ...rows(updates).map((u): NewsItem => ({ id: u.id, kind: 'update', at: u.created_at, title: u.text, by: by(u.created_by), canDelete })),
      ...realNotes.map((n): NewsItem => ({ id: n.id, kind: 'note', at: n.created_at, title: `Note on ${rowName.get(String(n.parent_row_id ?? n.row_id)) || 'a retailer'}`, detail: n.text, by: by(n.user_id) })),
      ...rows(files).map((f): NewsItem => ({ id: f.id, kind: 'file', at: f.created_at, title: `${f.name} attached`, by: by(f.uploaded_by) })),
      ...rows(products).map((p): NewsItem => ({ id: p.id, kind: 'product', at: p.created_at, title: `Product added: ${[p.name, p.size].filter(Boolean).join(', ')}` })),
      ...rows(promos).map((p): NewsItem => ({ id: p.id, kind: 'promotion', at: p.created_at, title: `${p.type} promotion at ${p.retailer}`, detail: `${format(parseISO(p.start_date), 'MMM d')} to ${format(parseISO(p.end_date), 'MMM d, yyyy')}`, by: by(p.created_by) })),
      ...[...visitDays].map(([day, list]): NewsItem => ({ id: `visit-${day}`, kind: 'visit', at: list[0].created_at, title: `${list.length} store ${list.length === 1 ? 'visit' : 'visits'}`, detail: [...new Set(list.map(v => v.store_name).filter(Boolean))].join(', ') })),
    ];
    return NextResponse.json({ items: items.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 100), days: DAYS });
  });
}

export async function POST(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const { actor, id } = await requireBrand(request, (await params).id);
    const { text } = z.object({ text: z.string().trim().min(1, 'Write an update first').max(2000) }).parse(await request.json());
    const { error } = await supabaseAdmin.from('brand_updates').insert({ scorecard_id: id, text, created_by: actor.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}
