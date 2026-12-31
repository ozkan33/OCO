import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { getUserFromToken } from '../../../../../lib/apiAuth';
import { logger } from '../../../../../lib/logger';
import { Capability, Role, getRoleFromUser, hasCapability } from '../../../../../lib/rbac';
import { resolveAuthorInfo } from '../../../../../lib/commentAuthors';
import { parseVisitComment, visitMatcher } from '../../../../../lib/visitComments';

const PAGE = 1000;
const WINDOW_DAYS = 90;

async function fetchAll(table: 'comments' | 'market_visits', columns: string, since: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .select(columns)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

// GET /api/admin/home-activity - who on the team did what, for the Home page
export async function GET(request: Request) {
  let role;
  try {
    role = getRoleFromUser(await getUserFromToken(request));
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasCapability(role, Capability.SCORECARD_WRITE) || !hasCapability(role, Capability.ADMIN_ACCESS)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
    const [comments, visits, titles] = await Promise.all([
      fetchAll('comments', 'id, user_id, scorecard_id, row_id, parent_row_id, market_visit_id, text, created_at', since),
      fetchAll('market_visits', 'id, user_id, brands, visit_date, store_name, note, created_at', since),
      supabaseAdmin.from('user_scorecards').select('id, title'),
    ]);
    if (titles.error) throw titles.error;
    const brandOf = new Map((titles.data ?? []).map(s => [s.id, s.title ?? '']));
    const matchVisit = visitMatcher(visits);

    // A visit writes its note onto each matching scorecard row and store, so
    // those comments locate the visit's chain but are not notes in their own right.
    const visitRows: Record<string, { scorecardId: string; rowId: string }[]> = {};
    const notes: { userId: string; scorecardId: string; rowId: string; at: string }[] = [];
    for (const c of comments) {
      const rowId = String(c.parent_row_id ?? c.row_id);
      const visitId = c.market_visit_id ?? matchVisit(c, brandOf.get(c.scorecard_id) ?? '');
      if (visitId) (visitRows[visitId] ??= []).push({ scorecardId: c.scorecard_id, rowId });
      else if (c.user_id && !parseVisitComment(c.text)) notes.push({ userId: c.user_id, scorecardId: c.scorecard_id, rowId, at: c.created_at });
    }

    const authors = await resolveAuthorInfo([...notes.map(n => n.userId), ...visits.map(v => v.user_id)]);
    const people: Record<string, string> = {};
    for (const [id, info] of authors) {
      if (info.role !== Role.BRAND) people[id] = info.name;
    }

    return NextResponse.json({
      people,
      notes: notes.filter(n => people[n.userId]),
      visits: visits.filter(v => people[v.user_id]).map(v => ({ id: v.id, userId: v.user_id, brands: v.brands ?? [], at: v.created_at })),
      visitRows,
    });
  } catch (err) {
    logger.error('Home activity GET failed:', err);
    return NextResponse.json({ error: 'Failed to load activity' }, { status: 500 });
  }
}
