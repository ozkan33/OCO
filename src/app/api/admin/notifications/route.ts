import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { getUserFromToken } from '../../../../../lib/apiAuth';
import { logger } from '../../../../../lib/logger';
import { Capability, getRoleFromUser, hasCapability } from '../../../../../lib/rbac';
import { markNotificationsReadSchema } from '../../../../../lib/schemas';
import { resolveAuthorInfo } from '../../../../../lib/commentAuthors';
import { STAFF_RECIPIENT } from '../../../../../lib/taskNotifications';
import { z } from 'zod';

// Shared admin alerts for people who manage scorecards, plus the caller's own task alerts.
function visibleTo(userId: string, role: ReturnType<typeof getRoleFromUser>) {
  const own = `and(recipient_role.eq.${STAFF_RECIPIENT},recipient_user_id.eq.${userId})`;
  return hasCapability(role, Capability.SCORECARD_WRITE) ? `recipient_role.eq.ADMIN,${own}` : own;
}

// GET /api/admin/notifications - Fetch notifications for admin
export async function GET(request: Request) {
  try {
    const user = await getUserFromToken(request);
    const role = getRoleFromUser(user);

    if (!hasCapability(role, Capability.ADMIN_ACCESS)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Fetch recent notifications
    const { data: notifications, error } = await supabaseAdmin
      .from('notifications')
      .select('*')
      .or(visibleTo(user.id, role))
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      logger.error('Failed to fetch notifications:', error);
      return NextResponse.json({ error: 'Failed to fetch notifications' }, { status: 500 });
    }

    // Count unread
    const { count: unreadCount, error: countErr } = await supabaseAdmin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .or(visibleTo(user.id, role))
      .eq('is_read', false);

    if (countErr) {
      logger.error('Failed to count unread notifications:', countErr);
    }

    // actor_name was historically written as the brand name for portal users
    // ("JWS"), so resolve the person from actor_user_id at read time.
    const authors = await resolveAuthorInfo((notifications || []).map((n: any) => n.actor_user_id)).catch(() => new Map());
    const withNames = (notifications || []).map((n: any) => {
      const info = n.actor_user_id ? authors.get(n.actor_user_id) : undefined;
      return info ? { ...n, actor_name: info.name, actor_brand: info.brandName } : { ...n, actor_brand: null };
    });

    return NextResponse.json({
      notifications: withNames,
      unreadCount: unreadCount ?? 0,
    });
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
}

// PATCH /api/admin/notifications - Mark notifications as read
export async function PATCH(request: Request) {
  try {
    const user = await getUserFromToken(request);
    const role = getRoleFromUser(user);

    if (!hasCapability(role, Capability.ADMIN_ACCESS)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const parsed = markNotificationsReadSchema.parse(body);

    if (parsed.markAllRead) {
      const { error } = await supabaseAdmin
        .from('notifications')
        .update({ is_read: true })
        .or(visibleTo(user.id, role))
        .eq('is_read', false);

      if (error) {
        logger.error('Failed to mark all notifications read:', error);
        return NextResponse.json({ error: 'Failed to update notifications' }, { status: 500 });
      }

      return NextResponse.json({ updated: 'all' });
    }

    if (parsed.ids && parsed.ids.length > 0) {
      const { error } = await supabaseAdmin
        .from('notifications')
        .update({ is_read: true })
        .or(visibleTo(user.id, role))
        .in('id', parsed.ids);

      if (error) {
        logger.error('Failed to mark notifications read:', error);
        return NextResponse.json({ error: 'Failed to update notifications' }, { status: 500 });
      }

      return NextResponse.json({ updated: parsed.ids.length });
    }

    return NextResponse.json({ updated: 0 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request', issues: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
}
