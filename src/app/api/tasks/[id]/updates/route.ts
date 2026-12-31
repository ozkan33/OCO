import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { resolveAuthorInfo } from '../../../../../../lib/commentAuthors';
import { handleTaskRoute, loadTaskFor, requireStaff } from '../../../../../../lib/tasks';
import { notifyTask } from '../../../../../../lib/taskNotifications';
import type { TaskUpdate } from '../../../../../../lib/taskTypes';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const task = await loadTaskFor(await requireStaff(request), (await params).id);
    const { data, error } = await supabaseAdmin.from('task_updates').select('*').eq('task_id', task.id).order('created_at', { ascending: false }).limit(500);
    if (error) throw error;
    const authors = await resolveAuthorInfo((data ?? []).map(u => u.user_id));
    const updates: TaskUpdate[] = (data ?? []).map(u => ({ id: u.id, body: u.body, at: u.created_at, author: authors.get(u.user_id)?.name ?? 'Former team member' }));
    return NextResponse.json({ updates });
  });
}

export async function POST(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const actor = await requireStaff(request);
    const task = await loadTaskFor(actor, (await params).id);
    const { body } = z.object({ body: z.string().trim().min(1).max(5000) }).parse(await request.json());
    const { error } = await supabaseAdmin.from('task_updates').insert({ task_id: task.id, user_id: actor.id, body });
    if (error) throw error;
    await notifyTask('task_update', task, actor.id, [task.created_by, ...task.task_deliverables.map((d: any) => d.assignee_id)]);
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}
