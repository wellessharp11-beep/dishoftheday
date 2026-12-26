// The game talks to its own small server (/api/...). On plain file hosting such
// as GitHub Pages there is no server: scripts/build-site.mjs then writes the
// answers to files under site/, and marks the page with <meta name="hosting">.
// What needs the AI goes to the helper (worker/), if the page names one in
// <meta name="helper">.
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const missing = (kind, message) => reply(404, { status: 'error', kind, message });

export function createGameFetch({ isStatic, fetchImpl, helper = null }) {
  if (!isStatic) return fetchImpl;
  return async (url, options = {}) => {
    if (!String(url).startsWith('/api/')) return fetchImpl(url, options);
    const ask = options.body ? JSON.parse(options.body) : {};
    const file = async (path, kind, message) => {
      const res = await fetchImpl(path, { cache: 'no-cache', signal: options.signal });
      return res.ok ? res : missing(kind, message);
    };
    const askHelper = () => fetchImpl(helper + url, options);
    switch (url) {
      case '/api/status': return helper ? askHelper() : reply(200, { modelConfigured: false, model: null });
      case '/api/known': return file('site/known.json', 'offline', 'Not available.');
      case '/api/daily': return /^\d{4}-\d{2}-\d{2}$/.test(ask.date) ? file(`site/daily/${ask.date}.json`, 'no-dish', 'No dish is planned for today.') : missing('bad-request', 'Bad date.');
      case '/api/level': {
        if (!/^[a-z0-9-]{1,120}$/.test(ask.id)) return missing('not-found', 'Bad recipe id.');
        const ready = await file(`site/levels/${ask.id}.json`, 'not-found', 'This recipe can\'t be cooked on the website yet.');
        return ready.ok || !helper ? ready : askHelper();
      }
      default: return helper ? askHelper() : reply(503, { status: 'error', kind: 'not-configured', message: 'The website has no AI.' });
    }
  };
}

export const IS_STATIC = globalThis.document?.querySelector('meta[name="hosting"]')?.content === 'static';
const HELPER = globalThis.document?.querySelector('meta[name="helper"]')?.content || null;
export const HAS_HELPER = Boolean(HELPER);
export const gameFetch = createGameFetch({ isStatic: IS_STATIC, helper: HELPER, fetchImpl: (...a) => fetch(...a) });
