import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { getUserFromToken } from '../../../../lib/apiAuth';
import { logger } from '../../../../lib/logger';
import { addVisitNotes } from '../../../../lib/visitNotes';
import { resolveAuthorInfo } from '../../../../lib/commentAuthors';
import { Capability, hasCapability, getRoleFromUser } from '../../../../lib/rbac';
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'heif']);

// Identify an image from its leading bytes.
function sniffImage(b: Buffer): { mime: string; ext: string } | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.toString('latin1', 4, 8) === 'ftyp' && HEIF_BRANDS.has(b.toString('latin1', 8, 12))) return { mime: 'image/heic', ext: 'heic' };
  return null;
}

const PHOTO_URL_TTL_SECONDS = 60 * 60; // 1 hour signed URLs

async function signPhoto(path: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from('market-photos')
    .createSignedUrl(path, PHOTO_URL_TTL_SECONDS);
  if (error || !data) {
    logger.warn('Signed URL generation failed:', error?.message);
    return null;
  }
  return data.signedUrl;
}

// POST /api/market-visits — upload a visit photo
export async function POST(request: Request) {
  let user;
  try {
    user = await getUserFromToken(request);
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const role = getRoleFromUser(user);
  if (!hasCapability(role, Capability.MARKET_VISITS_CREATE)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const formData = await request.formData();

    const file = formData.get('file') as File | null;
    const visitDate = formData.get('visit_date') as string | null;
    const latitude = formData.get('latitude') as string | null;
    const longitude = formData.get('longitude') as string | null;
    const accuracyRaw = formData.get('accuracy_m') as string | null;
    const locationSourceRaw = formData.get('location_source') as string | null;
    const photoTakenAtRaw = formData.get('photo_taken_at') as string | null;
    const address = formData.get('address') as string | null;
    const storeName = formData.get('store_name') as string | null;
    const note = formData.get('note') as string | null;
    const brandsRaw = formData.get('brands') as string | null;

    // Validate file
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'Photo is required' }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'Photo must be under 10MB' }, { status: 400 });
    }
    // The file's own bytes decide what it is. The client-supplied name and MIME
    // type are ignored (iOS often sends them empty or wrong, and an attacker
    // controls both), so nothing but a real image is ever stored or served.
    const fileBytes = Buffer.from(await file.arrayBuffer());
    const sniffed = sniffImage(fileBytes);
    if (!sniffed) {
      return NextResponse.json({ error: 'Only JPEG, PNG, WebP and HEIC images are allowed' }, { status: 400 });
    }
    const mimeType = sniffed.mime;

    // Validate date — must be YYYY-MM-DD (Chrome, Safari, Firefox all use this format)
    if (!visitDate) {
      return NextResponse.json({ error: 'Visit date is required' }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate) || isNaN(Date.parse(visitDate))) {
      return NextResponse.json({ error: 'Invalid date format' }, { status: 400 });
    }

    // Validate brands
    let brands: string[] = [];
    if (brandsRaw) {
      try {
        brands = JSON.parse(brandsRaw);
      } catch {
        return NextResponse.json({ error: 'Invalid brands format' }, { status: 400 });
      }
      // Validate only the submitted brand names exist as scorecard titles.
      // Using `in()` avoids scanning every scorecard on every upload.
      if (brands.length > 0) {
        const { data: scorecards } = await supabaseAdmin
          .from('user_scorecards')
          .select('title')
          .in('title', brands);
        const validBrands = new Set((scorecards || []).map((s: any) => s.title));
        const invalid = brands.filter(b => !validBrands.has(b));
        if (invalid.length > 0) {
          return NextResponse.json({ error: `Unknown brands: ${invalid.join(', ')}` }, { status: 400 });
        }
      }
    }
    if (brands.length === 0) {
      return NextResponse.json({ error: 'At least one brand is required' }, { status: 400 });
    }

    // Upload to Supabase Storage
    const storagePath = `${user.id}/${crypto.randomUUID()}.${sniffed.ext}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from('market-photos')
      .upload(storagePath, fileBytes, {
        contentType: mimeType,
        cacheControl: '3600',
      });

    if (uploadError) {
      logger.error('Market visit storage upload failed:', uploadError);
      return NextResponse.json({ error: 'Photo upload failed. Please try again.' }, { status: 500 });
    }

    // Insert database row — sanitize numeric fields to avoid NaN
    const parsedLat = latitude ? parseFloat(latitude) : null;
    const parsedLng = longitude ? parseFloat(longitude) : null;
    const parsedAccuracy = accuracyRaw ? parseFloat(accuracyRaw) : null;
    const VALID_SOURCES = ['exif', 'geolocation', 'manual'] as const;
    const locationSource = VALID_SOURCES.includes(locationSourceRaw as any)
      ? (locationSourceRaw as typeof VALID_SOURCES[number])
      : null;
    const parsedPhotoTakenAt = photoTakenAtRaw && !isNaN(Date.parse(photoTakenAtRaw))
      ? new Date(photoTakenAtRaw).toISOString()
      : null;
    // Placeholder public URL kept for legacy NOT NULL schema;
    // the gallery resolves signed URLs at read time via photo_storage_path.
    const { data: visit, error: dbError } = await supabaseAdmin
      .from('market_visits')
      .insert({
        user_id: user.id,
        photo_url: storagePath,
        photo_storage_path: storagePath,
        visit_date: visitDate,
        latitude: parsedLat !== null && !isNaN(parsedLat) ? parsedLat : null,
        longitude: parsedLng !== null && !isNaN(parsedLng) ? parsedLng : null,
        accuracy_m: parsedAccuracy !== null && !isNaN(parsedAccuracy) ? parsedAccuracy : null,
        location_source: locationSource,
        photo_taken_at: parsedPhotoTakenAt,
        address: address || null,
        store_name: storeName || null,
        note: note || null,
        brands: brands.filter(b => typeof b === 'string' && b.trim()),
      })
      .select()
      .single();

    if (dbError) {
      // Clean up uploaded file on DB failure
      await supabaseAdmin.storage.from('market-photos').remove([storagePath]);
      logger.error('Market visit DB insert failed:', dbError);
      return NextResponse.json({ error: 'Failed to save visit. Please try again.' }, { status: 500 });
    }

    // ── Auto-comment: match store_name to scorecard customer rows ──
    // Scorecards are a shared team pool, so the note goes to the tagged
    // brands' scorecards whoever created them and whichever internal role
    // (Admin, KAM, FSR) logged the visit.
    if (storeName && note) {
      await addVisitNotes({
        visitId: visit.id,
        visitDate,
        storeName,
        note,
        brands,
        author: { id: user.id, email: user.email || '' },
        actor: { id: user.id, name: user.user_metadata?.name || user.email?.split('@')[0] || 'Admin' },
      });
    }

    const signedUrl = await signPhoto(storagePath);
    return NextResponse.json({ ...visit, photo_url: signedUrl ?? visit.photo_url }, { status: 201 });
  } catch (err) {
    logger.error('Market visit POST failed:', err);
    return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 });
  }
}

// GET /api/market-visits — list visits with optional filters. Team-wide
// visibility for everyone with MARKET_VISITS_READ (ADMIN, KAM, FSR) so each
// role sees every visit the team has logged.
export async function GET(request: Request) {
  let user;
  try {
    user = await getUserFromToken(request);
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const readerRole = getRoleFromUser(user);
  if (!hasCapability(readerRole, Capability.MARKET_VISITS_READ) || !hasCapability(readerRole, Capability.ADMIN_ACCESS)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const { searchParams } = new URL(request.url);

    const brand = searchParams.get('brand');
    const dateFrom = searchParams.get('date_from');
    const dateTo = searchParams.get('date_to');
    const search = searchParams.get('search');
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50);
    const offset = (page - 1) * limit;

    let query = supabaseAdmin
      .from('market_visits')
      .select('*', { count: 'exact' })
      .order('visit_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (brand) {
      query = query.contains('brands', [brand]);
    }
    if (dateFrom) {
      query = query.gte('visit_date', dateFrom);
    }
    if (dateTo) {
      query = query.lte('visit_date', dateTo);
    }
    if (search) {
      const like = `%${search.replace(/[%_]/g, m => `\\${m}`)}%`;
      // Quote the value: a bare comma or parenthesis in the search text would
      // otherwise be parsed as filter syntax and fail the whole query.
      const q = `"${like.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      query = query.or(`store_name.ilike.${q},note.ilike.${q},address.ilike.${q}`);
    }

    query = query.range(offset, offset + limit - 1);

    const { data, count, error } = await query;

    if (error) {
      logger.error('Market visit GET failed:', error);
      return NextResponse.json({ error: 'Failed to load visits' }, { status: 500 });
    }

    // Resolve signed URLs in parallel — photos are stored in a private bucket
    const withSignedUrls = await Promise.all(
      (data || []).map(async v => ({
        ...v,
        photo_url: (await signPhoto(v.photo_storage_path)) ?? v.photo_url,
      })),
    );

    const authors = await resolveAuthorInfo(withSignedUrls.map(v => v.user_id).filter(Boolean)).catch(() => new Map());
    const withAuthors = withSignedUrls.map(v => {
      const info = v.user_id ? authors.get(v.user_id) : undefined;
      return { ...v, author: info ? { name: info.name, roleLabel: info.roleLabel } : null };
    });

    return NextResponse.json({ data: withAuthors, count, page, limit });
  } catch (err) {
    logger.error('Market visit GET failed:', err);
    return NextResponse.json({ error: 'Failed to load visits' }, { status: 500 });
  }
}
