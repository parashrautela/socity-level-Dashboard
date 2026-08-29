/* ==========================================================================
   HASH ROUTER
   ---------------------------------------------------------------------------
   The old build kept tab, role, selected pod and every filter in memory only.
   Refresh dropped you to Overview, the back button left the app, and you could
   not send a colleague a link to a ticket. For a console two or three staff
   share across shifts, that is daily friction.

   Routes:  #/pods/POD-A   #/parcels?tab=couriers&q=amazon   #/tickets/TCK-401
   ========================================================================== */

const listeners = new Set();

function parse() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = hash.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const query = {};
  new URLSearchParams(queryPart || '').forEach((v, k) => { query[k] = v; });
  return {
    view: segments[0] || 'overview',
    id: segments[1] ? decodeURIComponent(segments[1]) : null,
    query,
  };
}

let current = parse();

export const route = {
  get current() { return current; },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Navigate. `replace` avoids stacking history for filter churn. */
  go(view, { id = null, query = {}, replace = false } = {}) {
    let path = `#/${view}`;
    if (id) path += `/${encodeURIComponent(id)}`;
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '' && v !== 'all') params.set(k, v);
    });
    const qs = params.toString();
    if (qs) path += `?${qs}`;
    if (path === window.location.hash) return;
    if (replace) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
    current = parse();
    emit();
  },

  /** Merge into the current query string, keeping view and id. */
  setQuery(patch, { replace = true } = {}) {
    route.go(current.view, {
      id: current.id,
      query: { ...current.query, ...patch },
      replace,
    });
  },
};

function emit() { listeners.forEach((fn) => fn(current)); }

window.addEventListener('hashchange', () => { current = parse(); emit(); });
window.addEventListener('popstate', () => { current = parse(); emit(); });
