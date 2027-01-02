import { supabaseAdmin } from './supabaseAdmin';
import { logger } from './logger';
import { bestMatch } from './marketVisitMatcher';

export const visitNoteText = (visitDate: string, storeName: string | null, note: string | null) =>
  `[Market Visit — ${visitDate} · ${storeName || ''}] ${note || ''}`;

interface AddVisitNotes {
  visitId: string;
  visitDate: string;
  storeName: string;
  note: string;
  brands: string[];
  author: { id: string; email: string };
  actor: { id: string; name: string };
  createdAt?: string;
}

// Writes a visit's note onto the matching store row of each brand's scorecard.
// Never throws: a failed note must not fail saving the visit.
export async function addVisitNotes({ visitId, visitDate, storeName, note, brands, author, actor, createdAt }: AddVisitNotes) {
  try {
    const { data: matchedScorecards } = await supabaseAdmin
      .from('user_scorecards')
      .select('id, title, data')
      .in('title', brands);

    if (matchedScorecards && matchedScorecards.length > 0) {
      const timestamp = createdAt ?? new Date().toISOString();

      for (const sc of matchedScorecards) {
        const rows = sc.data?.rows || [];

        // Pick the overall best match across BOTH top-level chain names and
        // every chain's subgrid. Critical ordering: a weak cross-chain
        // subgrid hit (e.g. "Woodbury" in L&B's subgrid for a typed
        // "Kowalski's Woodbury") must not pre-empt an exact chain-row name
        // match on the correct chain.
        let matchedRow: any = null;
        let matchedSubRow: any = null;
        let bestScore = 0;

        const chainHit = bestMatch(rows as any[], (r: any) => r?.name, storeName);
        if (chainHit && chainHit.score > bestScore) {
          bestScore = chainHit.score;
          matchedRow = chainHit.item;
          matchedSubRow = null;
        }

        for (const r of rows) {
          const subRows = r?.subgrid?.rows;
          if (!Array.isArray(subRows)) continue;
          const hit = bestMatch(subRows as any[], (sr: any) => sr?.store_name, storeName);
          if (hit && hit.score > bestScore) {
            bestScore = hit.score;
            matchedRow = r;
            matchedSubRow = hit.item;
          }
        }

        if (matchedRow) {
          // Insert comment on the matched row. Embed the visited store name
          // so downstream UI can show *which* market visit each note came
          // from (older comments without this suffix render gracefully).
          const commentText = `[Market Visit — ${visitDate} · ${storeName}] ${note}`;
          const { data: comment, error: commentErr } = await supabaseAdmin
            .from('comments')
            .insert({
              scorecard_id: sc.id,
              user_id: author.id,
              user_email: author.email,
              row_id: String(matchedRow.id),
              text: commentText,
              market_visit_id: visitId,
              created_at: timestamp,
              updated_at: timestamp,
            })
            .select('id')
            .single();

          if (commentErr) {
            logger.error('Auto-comment insert failed:', commentErr);
            continue;
          }

          // ── Auto-fill subgrid comment ──
          // If we matched a specific subgrid row, comment only on that store.
          // Otherwise (chain-level match), comment on every subgrid row whose
          // name scores against the typed visit — but only one row with
          // the best score, to avoid fanning out across multiple stores.
          const subRowsToComment: any[] = matchedSubRow
            ? [matchedSubRow]
            : (() => {
                const fanoutHit = bestMatch(
                  (matchedRow.subgrid?.rows || []) as any[],
                  (sr: any) => sr?.store_name,
                  storeName,
                );
                return fanoutHit ? [fanoutHit.item] : [];
              })();

          for (const subRow of subRowsToComment) {
            const { error: subCommentErr } = await supabaseAdmin
              .from('comments')
              .insert({
                scorecard_id: sc.id,
                user_id: author.id,
                user_email: author.email,
                row_id: subRow.store_name, // store name as row_id for subgrid
                parent_row_id: String(matchedRow.id), // link to parent row
                text: commentText,
                market_visit_id: visitId,
                created_at: timestamp,
                updated_at: timestamp,
              });
            if (subCommentErr) logger.error('Subgrid comment insert failed:', subCommentErr);
          }

          // Notify brand users assigned to this scorecard
          const { data: assignments } = await supabaseAdmin
            .from('brand_user_assignments')
            .select('user_id')
            .eq('scorecard_id', sc.id);

          if (assignments && assignments.length > 0 && comment) {
            const rowName = matchedRow.name || `Row ${matchedRow.id}`;
            const message = `${actor.name} added a market visit note on ${rowName} in ${sc.title}`;
            const notifs = assignments.map((a: { user_id: string }) => ({
              recipient_role: 'BRAND',
              recipient_user_id: a.user_id,
              actor_user_id: actor.id,
              actor_name: actor.name,
              action_type: 'market_visit_comment_added',
              scorecard_id: sc.id,
              scorecard_name: sc.title,
              row_id: String(matchedRow.id),
              row_name: rowName,
              store_name: storeName,
              comment_id: comment.id,
              message,
              is_read: false,
            }));
            const { error: notifErr } = await supabaseAdmin.from('notifications').insert(notifs);
            if (notifErr) logger.error('Market visit notification failed:', notifErr);
          }
        }
      }
    }
  } catch (err) {
    logger.error('Auto-comment from market visit failed:', err);
  }
}

interface VisitBefore {
  id: string;
  user_id: string | null;
  visit_date: string;
  store_name: string | null;
  note: string | null;
}

// Takes a visit's note off the scorecards of brands it is no longer tagged with.
export async function removeVisitNotes(visit: VisitBefore, brands: string[]) {
  const { data: scorecards, error } = await supabaseAdmin
    .from('user_scorecards')
    .select('id')
    .in('title', brands);
  if (error) throw error;
  const scorecardIds = (scorecards || []).map((s: { id: string }) => s.id);
  if (scorecardIds.length === 0) return;

  const { error: linkedErr } = await supabaseAdmin
    .from('comments')
    .delete()
    .eq('market_visit_id', visit.id)
    .in('scorecard_id', scorecardIds);
  if (linkedErr) throw linkedErr;

  // Many older notes have no market_visit_id. Match those on author and exact
  // text, unless another visit would have written the same text.
  if (!visit.user_id || !visit.note) return;
  const { data: sameDay, error: sameDayErr } = await supabaseAdmin
    .from('market_visits')
    .select('id, store_name, note')
    .eq('user_id', visit.user_id)
    .eq('visit_date', visit.visit_date);
  if (sameDayErr) throw sameDayErr;
  const hasTwin = (sameDay || []).some(v =>
    v.id !== visit.id && (v.store_name || '') === (visit.store_name || '') && v.note === visit.note);
  if (hasTwin) return;

  const { error: unlinkedErr } = await supabaseAdmin
    .from('comments')
    .delete()
    .is('market_visit_id', null)
    .eq('user_id', visit.user_id)
    .eq('text', visitNoteText(visit.visit_date, visit.store_name, visit.note))
    .in('scorecard_id', scorecardIds);
  if (unlinkedErr) throw unlinkedErr;
}
