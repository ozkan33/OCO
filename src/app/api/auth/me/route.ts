import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { getRoleFromUser } from '../../../../../lib/rbac';
import { getUserFromToken } from '../../../../../lib/apiAuth';

export async function GET(request: Request) {
  try {
    const cookieHeader = request.headers.get('Cookie') ?? '';
    const accessToken = cookieHeader.match(/supabase-access-token=([^;]+)/)?.[1] ?? null;

    if (!accessToken) {
      return NextResponse.json({ error: 'No authentication token found' }, { status: 401 });
    }

    const { data: { user }, error } = await supabaseAdmin.auth.getUser(accessToken);

    if (error || !user) {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
    }

    // Role is stored in Supabase user_metadata when the user is created.
    // Unknown / missing role → null (never assume ADMIN, never synthesize a role).
    const role = getRoleFromUser(user);

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.user_metadata?.name ?? user.email,
        role,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Authentication failed' }, { status: 500 });
  }
}

// PATCH /api/auth/me — update the caller's display name. Only `name` is
// writable; the rest of user_metadata (including legacy role keys) is kept.
export async function PATCH(request: Request) {
  let userId: string;
  try {
    userId = (await getUserFromToken(request)).id;
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await request.json().catch(() => null);
    const raw = typeof body?.name === 'string' ? body.name : '';
    const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 80) {
      return NextResponse.json({ error: 'Name must be 2 to 80 characters' }, { status: 400 });
    }

    // Spread the stored metadata, not getUserFromToken's copy, which rewrites `role`.
    const { data: stored, error: readError } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (readError || !stored?.user) {
      return NextResponse.json({ error: 'Could not update name' }, { status: 500 });
    }
    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: { ...(stored.user.user_metadata || {}), name },
    });
    if (updateError) {
      return NextResponse.json({ error: 'Could not update name' }, { status: 500 });
    }
    return NextResponse.json({ user: { id: userId, email: stored.user.email, name } });
  } catch {
    return NextResponse.json({ error: 'Could not update name' }, { status: 500 });
  }
}
