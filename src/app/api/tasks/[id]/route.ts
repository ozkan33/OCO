import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { Role } from '../../../../../lib/rbac';
import { brandNameFor, canManageAny, handleTaskRoute, HttpError, loadTaskFor, patchTaskSchema, requireStaff } from '../../../../../lib/tasks';
import { clearTaskAlerts } from '../../../../../lib/taskNotifications';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const actor = await requireStaff(request);
    const task = await loadTaskFor(actor, (await params).id);
    if (!canManageAny(actor) && task.created_by !== actor.id) throw new HttpError(403, 'Forbidden');
    const input = patchTaskSchema.parse(await request.json());

    const patch: Record<string, unknown> = {};
    for (const k of ['title', 'description', 'category', 'priority', 'deadline'] as const) if (input[k] !== undefined) patch[k] = input[k];
    if (input.customerKey !== undefined) { patch.customer_key = input.customerKey; patch.customer_name = input.customer ?? null; }
    if (input.scorecardId !== undefined) { patch.scorecard_id = input.scorecardId; patch.brand_name = await brandNameFor(input.scorecardId); }
    if (input.done !== undefined) patch.completed_at = input.done ? task.completed_at ?? new Date().toISOString() : null;
    if (Object.keys(patch).length) {
      const { error } = await supabaseAdmin.from('tasks').update(patch).eq('id', task.id);
      if (error) throw error;
    }
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const actor = await requireStaff(request);
    const task = await loadTaskFor(actor, (await params).id);
    if (actor.role !== Role.ADMIN && task.created_by !== actor.id) throw new HttpError(403, 'Forbidden');
    const { error } = await supabaseAdmin.from('tasks').delete().eq('id', task.id);
    if (error) throw error;
    await clearTaskAlerts(task.id);
    return NextResponse.json({ ok: true });
  });
}
