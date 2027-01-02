import { useRef, useCallback } from 'react';

export interface CellDelta {
  rowId?: number | string;        // main grid row ID
  columnKey: string;
  value: any;
  parentRowId?: number | string;  // for subgrid cells
  subRowId?: number | string;     // for subgrid cells
}

interface DeltaState {
  deltas: CellDelta[];
  isStructural: boolean;
}

/**
 * Tracks granular cell-level changes between saves.
 * Uses refs (not state) to avoid re-renders on every keystroke.
 *
 * Cell edits → recordCellDelta() → accumulates in queue
 * Structural ops (add/delete row/col) → markStructuralChange() → forces full save
 * Save starts → flush() takes the queue, so edits made meanwhile wait for the next save
 * Save fails → restore() puts it back
 */
export function useDeltaTracker() {
  const deltasRef = useRef<CellDelta[]>([]);
  const structuralRef = useRef(false);

  // Dedupe key: last-write-wins for same cell
  const deltaKey = (d: CellDelta) =>
    d.parentRowId !== undefined
      ? `sub:${d.parentRowId}:${d.subRowId}:${d.columnKey}`
      : `${d.rowId}:${d.columnKey}`;

  const recordCellDelta = useCallback((delta: CellDelta) => {
    const key = deltaKey(delta);
    // Replace existing delta for same cell (last-write-wins)
    const existing = deltasRef.current;
    const idx = existing.findIndex(d => deltaKey(d) === key);
    if (idx !== -1) {
      existing[idx] = delta;
    } else {
      existing.push(delta);
    }
    // Cap at 500 to prevent unbounded growth — if exceeded, force full save
    if (existing.length > 500) {
      structuralRef.current = true;
      deltasRef.current = [];
    }
  }, []);

  const markStructuralChange = useCallback(() => {
    structuralRef.current = true;
    // Clear deltas — the full save that follows captures everything
    deltasRef.current = [];
  }, []);

  // Return current state and clear (call when a save starts)
  const flush = useCallback((): DeltaState => {
    const state: DeltaState = {
      deltas: [...deltasRef.current],
      isStructural: structuralRef.current,
    };
    deltasRef.current = [];
    structuralRef.current = false;
    return state;
  }, []);

  // Put back changes whose save failed; anything recorded since then wins.
  const restore = useCallback((state: DeltaState) => {
    if (state.isStructural || structuralRef.current) {
      structuralRef.current = true;
      deltasRef.current = [];
      return;
    }
    const newer = new Set(deltasRef.current.map(deltaKey));
    deltasRef.current = [...state.deltas.filter(d => !newer.has(deltaKey(d))), ...deltasRef.current];
  }, []);

  // Full reset (on scorecard switch)
  const reset = useCallback(() => {
    deltasRef.current = [];
    structuralRef.current = false;
  }, []);

  return { recordCellDelta, markStructuralChange, flush, restore, reset };
}
