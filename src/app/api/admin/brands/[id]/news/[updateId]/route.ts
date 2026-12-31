import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../../../lib/supabaseAdmin';
import { handleTaskRoute } from '../../../../../../../../lib/tasks';
import { requireBrand } from '../../../../../../../../lib/brandPageServer';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; updateId: string }> }) {
  return handleTaskRoute(async () => {
    const { id, updateId } = await params;
    const brand = await requireBrand(request, id);
    const { error } = await supabaseAdmin.from('brand_updates').delete().eq('id', z.string().uuid().parse(updateId)).eq('scorecard_id', brand.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}
