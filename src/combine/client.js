// Browser side of open-ended combinations.
//   - KnownCache: validated known combinations kept in localStorage, so known
//     combinations replay instantly and offline (no network, no model).
//   - Resolver: cache first; otherwise ask the local server (which asks the
//     model only if the combination is new). Same key in flight = one request.
// Nothing here ever sees the API key: the browser only talks to our own server.

import { comboKey, identityOf, entryProblems } from './identity.js';

const CACHE_KEY = 'splice-quiz/v1/known-combos';

export function createKnownCache(storage = globalThis.localStorage) {
  const map = new Map();
  const listeners = new Set();
  const load = () => {
    map.clear();
    try {
      const raw = storage?.getItem(CACHE_KEY);
      const data = raw ? JSON.parse(raw) : null;
      for (const e of Object.values(data?.entries || {})) if (!entryProblems(e).length) map.set(e.key, e);
    } catch { /* corrupt cache: start empty */ }
  };
  const save = () => {
    try { storage?.setItem(CACHE_KEY, JSON.stringify({ v: 1, entries: Object.fromEntries(map) })); } catch { /* storage full/blocked: memory only */ }
  };
  const notify = () => listeners.forEach((fn) => fn());
  load();
  return {
    get: (key) => map.get(key) || null,
    all: () => [...map.values()],
    size: () => map.size,
    /** Add one entry if valid and new. Returns true if added. */
    put(entry) {
      if (entryProblems(entry).length || map.has(entry.key)) return false;
      map.set(entry.key, entry);
      save();
      notify();
      return true;
    },
    /** Merge many (e.g. from the server). Invalid entries are skipped. */
    merge(entries) {
      let added = 0;
      for (const e of entries || []) if (!entryProblems(e).length && !map.has(e.key)) { map.set(e.key, e); added++; }
      if (added) { save(); notify(); }
      return added;
    },
    reload() { load(); notify(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    storageKey: CACHE_KEY,
  };
}

export function createResolver({ cache, fetchImpl = globalThis.fetch?.bind(globalThis), endpoint = '/api/combine', knownEndpoint = '/api/known', timeoutMs = 30000 }) {
  const inflight = new Map();

  async function ask(key, tool, inputs) {
    if (typeof fetchImpl !== 'function') return { status: 'error', kind: 'offline', message: 'No network available.' };
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetchImpl(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, inputs }), signal: controller?.signal });
    } catch (e) {
      return { status: 'error', kind: e?.name === 'AbortError' ? 'timeout' : 'offline', message: e?.name === 'AbortError' ? 'The kitchen server took too long.' : 'Can\'t reach the kitchen server.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
    let data;
    try { data = await res.json(); } catch { return { status: 'error', kind: 'malformed', message: `The server sent an unreadable answer (HTTP ${res.status}).` }; }
    if (data?.status === 'ok') {
      const problems = entryProblems(data.entry);
      if (problems.length || data.entry.key !== key) return { status: 'error', kind: 'malformed', message: 'The server sent a combination that failed validation.' };
      cache.put(data.entry);
      return { status: 'ok', entry: data.entry, source: data.source || 'server' };
    }
    if (data?.status === 'no-combination') return { status: 'no-combination', reason: String(data.reason || 'That doesn\'t make anything.'), source: data.source };
    return { status: 'error', kind: data?.kind || 'server', message: String(data?.message || `Server error (HTTP ${res.status}).`) };
  }

  return {
    keyFor: (tool, inputs) => comboKey(tool, inputs.map(identityOf)),
    /** inputs: descriptors {label, category, form, state}. Never throws. */
    resolve(tool, inputs) {
      const key = comboKey(tool, inputs.map(identityOf));
      const hit = cache.get(key);
      if (hit) return Promise.resolve({ status: 'ok', entry: hit, source: 'cache' });
      if (inflight.has(key)) return inflight.get(key);
      const p = ask(key, tool, inputs).catch((e) => ({ status: 'error', kind: 'client', message: String(e?.message || e) })).finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    /** Pull every known combination from the server into the cache (for offline play). */
    async sync() {
      try {
        const res = await fetchImpl(knownEndpoint, { headers: { Accept: 'application/json' } });
        if (!res.ok) return { ok: false, added: 0 };
        const data = await res.json();
        return { ok: true, added: cache.merge(data?.combos) };
      } catch {
        return { ok: false, added: 0 };
      }
    },
  };
}
