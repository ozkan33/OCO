import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { canManageAny, handleTaskRoute, HttpError } from '../../../../lib/tasks';
import { requireSalesViewer } from '../../../../lib/brandPageServer';
import { requireAdmin } from '../../../../lib/products';
import { Role } from '../../../../lib/rbac';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  region: z.string().trim().max(60).default(''),
  headOffice: z.string().trim().max(120).default(''),
});

export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    const actor = await requireSalesViewer(request);
    const { data, error } = await supabaseAdmin.from('distributors').select('id, name, region, head_office').limit(1000);
    if (error) throw error;
    const distributors = (data ?? []).map(d => ({ id: d.id, name: d.name, region: d.region, headOffice: d.head_office }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ distributors, canManage: actor.role === Role.ADMIN, canOpenScorecards: canManageAny(actor) });
  });
}

export async function POST(request: Request) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const d = schema.parse(await request.json());
    const { error } = await supabaseAdmin.from('distributors').insert({ name: d.name, region: d.region, head_office: d.headOffice });
    if (error?.code === '23505') throw new HttpError(409, `${d.name} is already on the list`);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}
