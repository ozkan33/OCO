// Logging a visit also writes its note onto the matching scorecard rows as a
// "[Market Visit — 2026-12-17 · STORE] note" comment. Many of those rows have
// no market_visit_id, so the visit is recovered from what the comment says.
const VISIT_COMMENT = /^\[Market Visit\s*[—-]\s*(\d{4}-\d{2}-\d{2})(?:\s*·\s*([^\]]*))?\]\s*([\s\S]*)$/;

export function parseVisitComment(text: string): { date: string; store: string; note: string } | null {
  const m = VISIT_COMMENT.exec(text ?? '');
  return m ? { date: m[1], store: (m[2] ?? '').trim(), note: m[3].trim() } : null;
}

type VisitLike = { id: string; user_id: string | null; visit_date: string; store_name: string | null; note: string | null; brands: string[] | null };

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function visitMatcher(visits: VisitLike[]) {
  const byDay = new Map<string, VisitLike[]>();
  for (const v of visits) {
    const k = `${v.user_id}|${v.visit_date.slice(0, 10)}`;
    byDay.set(k, [...(byDay.get(k) ?? []), v]);
  }
  return (c: { user_id: string | null; text: string }, brand: string): string | null => {
    const p = parseVisitComment(c.text);
    if (!p) return null;
    const candidates = (byDay.get(`${c.user_id}|${p.date}`) ?? []).filter(v =>
      v.brands?.includes(brand) && (p.store ? norm(v.store_name) === norm(p.store) : norm(v.note) === norm(p.note)));
    return (candidates.find(v => norm(v.note) === norm(p.note)) ?? candidates[0])?.id ?? null;
  };
}
