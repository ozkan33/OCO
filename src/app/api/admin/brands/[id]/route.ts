import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { handleTaskRoute } from '../../../../../../lib/tasks';
import { loadBrandPage, requireBrand } from '../../../../../../lib/brandPageServer';

type Ctx = { params: Promise<{ id: string }> };

const long = z.string().trim().max(10000);
const profileSchema = z.object({
  about: long, story: long, mission: long,
  website: z.string().trim().max(300).transform(v => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
    .refine(v => !v || z.string().url().safeParse(v).success, "The website address doesn't look right"),
});

export async function GET(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => NextResponse.json(await loadBrandPage(request, (await params).id)));
}

export async function PUT(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const { actor, id } = await requireBrand(request, (await params).id);
    const profile = profileSchema.parse(await request.json());
    const { error } = await supabaseAdmin.from('brand_profiles')
      .upsert({ scorecard_id: id, ...profile, updated_by: actor.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}
