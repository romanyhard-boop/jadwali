// Tiny hash router. Using the URL hash means the current screen survives rotation and
// reloads ("process death") and the system Back button works naturally.

import { useCallback, useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'table'; id: string }
  | { name: 'trash' }
  | { name: 'settings' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'table' && parts[1]) return { name: 'table', id: decodeURIComponent(parts[1]) };
  if (parts[0] === 'trash') return { name: 'trash' };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

export function toHash(r: Route): string {
  switch (r.name) {
    case 'table':
      return `#/table/${encodeURIComponent(r.id)}`;
    case 'trash':
      return '#/trash';
    case 'settings':
      return '#/settings';
    default:
      return '#/';
  }
}

export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const navigate = useCallback((r: Route) => {
    window.location.hash = toHash(r);
  }, []);
  /** Goes back in history if possible, otherwise to Home. */
  const back = useCallback(() => {
    if (window.history.length > 1) window.history.back();
    else window.location.hash = '#/';
  }, []);
  return { route, navigate, back };
}
