// Saving progress locally. We save the ACTION LOG, not the board, and rebuild
// the board by replaying it through the engine. So a corrupted, tampered or
// outdated save can never create an impossible state: it is just discarded.

import { replay } from './engine.js';
import { hashString } from './daily.js';

const PREFIX = 'splice-quiz/v1';

/** Wraps localStorage; falls back to memory if storage is blocked (private mode etc.). */
export function makeStore(backing = globalThis.localStorage) {
  const memory = new Map();
  let persistent = true;
  try {
    const k = `${PREFIX}/probe`;
    backing.setItem(k, '1');
    backing.removeItem(k);
  } catch {
    persistent = false;
  }
  return {
    persistent,
    get: (k) => {
      try { return persistent ? backing.getItem(k) : memory.get(k) ?? null; } catch { return null; }
    },
    set: (k, v) => {
      try { if (persistent) backing.setItem(k, v); else memory.set(k, v); return true; } catch { return false; }
    },
    remove: (k) => {
      try { if (persistent) backing.removeItem(k); else memory.delete(k); } catch { /* ignore */ }
    },
  };
}

/** Changes whenever the puzzle's rules change, so old saves are not replayed against new rules. */
export const puzzleFingerprint = (puzzle) =>
  hashString(JSON.stringify([puzzle.start, puzzle.target, puzzle.transitions])).toString(36);

export const progressKey = (puzzle, dateKey) =>
  puzzle.kind === 'recipe' && !/^\d{4}-/.test(dateKey) ? `${PREFIX}/recipe/${puzzle.id}` : puzzle.kind === 'tutorial' ? `${PREFIX}/tutorial/${puzzle.id}` : `${PREFIX}/daily/${dateKey}/${puzzle.id}`;

export function saveProgress(store, puzzle, dateKey, actions) {
  return store.set(progressKey(puzzle, dateKey), JSON.stringify({ v: 1, puzzleId: puzzle.id, fp: puzzleFingerprint(puzzle), actions }));
}

/** Returns { status: 'none' | 'restored' | 'discarded', state?, actions, reason? }. */
export function loadProgress(store, puzzle, dateKey) {
  const raw = store.get(progressKey(puzzle, dateKey));
  if (!raw) return { status: 'none', actions: [] };
  try {
    const data = JSON.parse(raw);
    if (data?.v !== 1 || data.puzzleId !== puzzle.id || !Array.isArray(data.actions)) throw new Error('unexpected format');
    if (data.fp !== puzzleFingerprint(puzzle)) throw new Error('the puzzle has changed since this was saved');
    const state = replay(puzzle, data.actions);
    return { status: 'restored', state, actions: data.actions };
  } catch (e) {
    store.remove(progressKey(puzzle, dateKey));
    return { status: 'discarded', actions: [], reason: e.message };
  }
}

export function clearProgress(store, puzzle, dateKey) {
  store.remove(progressKey(puzzle, dateKey));
}

export const prefKey = (name) => `${PREFIX}/pref/${name}`;
