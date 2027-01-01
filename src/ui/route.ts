import { useSyncExternalStore } from 'react';
const sub = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };
export const useRoute = () => useSyncExternalStore(sub, () => location.hash).replace(/^#\/?/, '').split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
export const go = (...parts: string[]) => { location.hash = '/' + parts.map(encodeURIComponent).join('/'); };
