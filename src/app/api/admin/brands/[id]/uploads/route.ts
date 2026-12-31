import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../../../lib/tasks';
import { requireBrand } from '../../../../../../../lib/brandPageServer';
import { BRAND_BUCKET, extensionOf, FILE_TYPES, PHOTO_TYPES } from '../../../../../../../lib/brandPage';

const schema = z.object({ name: z.string().min(1).max(255), kind: z.enum(['file', 'photo']) });

// A one-time address the browser uploads the file to.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleTaskRoute(async () => {
    const { id } = await requireBrand(request, (await params).id);
    const { name, kind } = schema.parse(await request.json());
    const ext = extensionOf(name);
    if (kind === 'photo' && !PHOTO_TYPES.includes(ext)) throw new HttpError(400, 'Use a JPG, PNG or WebP photo');
    if (!FILE_TYPES.includes(ext)) throw new HttpError(400, `Files ending in ".${ext || '?'}" can't be attached`);
    const { data, error } = await supabaseAdmin.storage.from(BRAND_BUCKET).createSignedUploadUrl(`${id}/${kind}-${randomUUID()}.${ext}`);
    if (error) throw error;
    return NextResponse.json({ path: data.path, url: data.signedUrl });
  });
}
