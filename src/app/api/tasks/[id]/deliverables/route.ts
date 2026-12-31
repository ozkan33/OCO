import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { assertStaffAssignees, canManageAny, deliverableSchema, handleTaskRoute, HttpError, loadTaskFor, requireStaff } from '../../../../../../lib/tasks';
import { notifyTask } from '../../../../../../lib/taskNotifications';

type Ctx = { params: Promise<{ id: string }> };

async function load(request: Request, { params }: Ctx) {
  const actor = await requireStaff(request);
  const task = await loadTaskFor(actor, (await params).id);
  return { actor, task, canEdit: canManageAny(actor) || task.created_by === actor.id };
}

export async function POST(request: Request, ctx: Ctx) {
  return handleTaskRoute(async () => {
    const { actor, task, canEdit } = await load(request, ctx);
    if (!canEdit) throw new HttpError(403, 'Forbidden');
    const d = deliverableSchema.parse(await request.json());
    await assertStaffAssignees([d.assigneeId]);
    const { error } = await supabaseAdmin.from('task_deliverables').insert({ task_id: task.id, title: d.title, assignee_id: d.assigneeId, priority: d.priority });
    if (error) throw error;
    await notifyTask('task_assigned', task, actor.id, [d.assigneeId]);
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}

// Assignees may tick off their own deliverable; anything else needs edit rights.
export async function PATCH(request: Request, ctx: Ctx) {
  return handleTaskRoute(async () => {
    const { actor, task, canEdit } = await load(request, ctx);
    const input = z.object({ id: z.string().uuid(), done: z.boolean() }).parse(await request.json());
    const current = task.task_deliverables.find((d: any) => d.id === input.id);
    if (!current) throw new HttpError(404, 'Deliverable not found');
    if (!canEdit && current.assignee_id !== actor.id) throw new HttpError(403, 'Forbidden');
    const { error } = await supabaseAdmin.from('task_deliverables').update({ completed_at: input.done ? new Date().toISOString() : null }).eq('id', input.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request, ctx: Ctx) {
  return handleTaskRoute(async () => {
    const { task, canEdit } = await load(request, ctx);
    if (!canEdit) throw new HttpError(403, 'Forbidden');
    const { id } = z.object({ id: z.string().uuid() }).parse(await request.json());
    const { error } = await supabaseAdmin.from('task_deliverables').delete().eq('id', id).eq('task_id', task.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}
