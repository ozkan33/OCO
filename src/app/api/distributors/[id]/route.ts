import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../lib/tasks';
import { requireAdmin } from '../../../../../lib/products';

type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  region: z.string().trim().max(60),
  headOffice: z.string().trim().max(120),
});

export async function PUT(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const id = z.string().uuid().parse((await params).id);
    const d = schema.parse(await request.json());
    const { data, error } = await supabaseAdmin.from('distributors').update({ name: d.name, region: d.region, head_office: d.headOffice }).eq('id', id).select('id');
    if (error?.code === '23505') throw new HttpError(409, `${d.name} is already on the list`);
    if (error) throw error;
    if (!data?.length) throw new HttpError(404, 'Distributor not found');
    return NextResponse.json({ ok: true });
  });
}

// Scorecards keep their Route To Market text; it just stops matching.
export async function DELETE(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const { error } = await supabaseAdmin.from('distributors').delete().eq('id', z.string().uuid().parse((await params).id));
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}
