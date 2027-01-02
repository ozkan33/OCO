import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { canManageAny, handleTaskRoute } from '../../../../../lib/tasks';
import { requireManager, requireSalesViewer } from '../../../../../lib/brandPageServer';
import { mapReview, reviewSchema } from '../../../../../lib/salesServer';

export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    const viewer = await requireSalesViewer(request);
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabaseAdmin.from('category_reviews').select('*').order('created_at').order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return NextResponse.json({ reviews: rows.map(mapReview), canEdit: canManageAny(viewer) });
  });
}

export async function POST(request: Request) {
  return handleTaskRoute(async () => {
    const actor = await requireManager(request);
    const { error } = await supabaseAdmin.from('category_reviews').insert({ ...reviewSchema.parse(await request.json()), created_by: actor.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}
