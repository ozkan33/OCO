import { supabaseAdmin } from './supabaseAdmin';
import { logger } from './logger';
import { resolveAuthorInfo } from './commentAuthors';
import type { TaskAlert } from './taskTypes';

// Kept apart from 'ADMIN' alerts, which every admin shares along with their read state.
export const STAFF_RECIPIENT = 'STAFF';

interface AlertTask { id: string; title: string; brand_name: string | null }

// Never throws: a missed alert must not undo the task change that caused it.
export async function notifyTask(action: TaskAlert, task: AlertTask, actorId: string, recipients: (string | null | undefined)[]) {
  const to = [...new Set(recipients)].filter((id): id is string => !!id && id !== actorId);
  if (!to.length) return;
  try {
    const actor = (await resolveAuthorInfo([actorId])).get(actorId)?.name ?? 'A team member';
    const message = action === 'task_assigned' ? `${actor} assigned you ${task.title}` : `${actor} posted an update on ${task.title}`;
    const { error } = await supabaseAdmin.from('notifications').insert(to.map(id => ({
      recipient_role: STAFF_RECIPIENT, recipient_user_id: id, actor_user_id: actorId, actor_name: actor,
      action_type: action, scorecard_name: task.brand_name, row_id: task.id, row_name: task.title, message, is_read: false,
    })));
    if (error) throw error;
  } catch (err) {
    logger.error(`Failed to send ${action} alerts:`, err);
  }
}

export async function clearTaskAlerts(taskId: string) {
  const { error } = await supabaseAdmin.from('notifications').delete().eq('recipient_role', STAFF_RECIPIENT).eq('row_id', taskId);
  if (error) logger.error('Failed to clear task alerts:', error);
}
