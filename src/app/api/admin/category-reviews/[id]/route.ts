import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../../lib/tasks';
import { requireManager } from '../../../../../../lib/brandPageServer';
import { reviewSchema } from '../../../../../../lib/salesServer';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    await requireManager(request);
    const id = z.string().uuid().parse((await params).id);
    const { data, error } = await supabaseAdmin.from('category_reviews').update(reviewSchema.parse(await request.json())).eq('id', id).select('id');
    if (error) throw error;
    if (!data.length) throw new HttpError(404, 'It may have been deleted. Reload the page.');
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    await requireManager(request);
    const { error } = await supabaseAdmin.from('category_reviews').delete().eq('id', z.string().uuid().parse((await params).id));
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}
