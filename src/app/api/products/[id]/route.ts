import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../lib/tasks';
import { BRAND_BUCKET } from '../../../../../lib/brandPage';
import { productSchema, requireAdmin, throwDbError, toRow } from '../../../../../lib/products';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const userId = await requireAdmin(request);
    const id = z.string().uuid().parse((await params).id);
    const row = toRow(productSchema.parse(await request.json()), userId);
    const { data: before } = await supabaseAdmin.from('products').select('*').eq('id', id).maybeSingle();
    const { data, error } = await supabaseAdmin.from('products').update(row).eq('id', id).select('id');
    if (error) throwDbError(error);
    if (!data?.length) throw new HttpError(404, 'Product not found');
    if (before?.photo_path && row.photo_path !== undefined && row.photo_path !== before.photo_path) await supabaseAdmin.storage.from(BRAND_BUCKET).remove([before.photo_path]);
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const { data, error } = await supabaseAdmin.from('products').delete().eq('id', z.string().uuid().parse((await params).id)).select('photo_path');
    if (error) throw error;
    const photos = data.map(p => p.photo_path).filter(Boolean);
    if (photos.length) await supabaseAdmin.storage.from(BRAND_BUCKET).remove(photos);
    return NextResponse.json({ ok: true });
  });
}
