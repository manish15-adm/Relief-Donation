// What one person chose for their own screen: language, text size and colours. Kept in this browser only.
export type Lang = 'en' | 'hi' | 'gu';
export type Theme = 'tarp' | 'forest' | 'night' | 'contrast';
export type Size = 'normal' | 'large' | 'larger';
export type Prefs = { lang: Lang; theme: Theme; size: Size };

const KEY = 'uc61.prefs';
const DEFAULTS: Prefs = { lang: 'en', theme: 'tarp', size: 'normal' };
export const THEMES: { id: Theme; name: string; swatch: [string, string, string] }[] = [
  { id: 'tarp', name: 'Relief blue', swatch: ['#132852', '#214ECC', '#F3F6FB'] },
  { id: 'forest', name: 'Monsoon green', swatch: ['#0E6B4E', '#F2C230', '#FFFFFF'] },
  { id: 'night', name: 'Night desk', swatch: ['#0B1424', '#5B9BFF', '#F5A800'] },
  { id: 'contrast', name: 'High contrast', swatch: ['#000000', '#FFE600', '#FFFFFF'] },
];
export const SIZES: { id: Size; label: string }[] = [
  { id: 'normal', label: 'A' }, { id: 'large', label: 'A+' }, { id: 'larger', label: 'A++' },
];

let current: Prefs = load();
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return {
      lang: saved.lang === 'hi' || saved.lang === 'gu' ? saved.lang : 'en',
      theme: THEMES.some((t) => t.id === saved.theme) ? (saved.theme as Theme) : DEFAULTS.theme,
      size: SIZES.some((s) => s.id === saved.size) ? (saved.size as Size) : DEFAULTS.size,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Puts the choices on the page: colours, text size and the language the page declares to screen readers. */
export function applyPrefs() {
  const root = document.documentElement;
  root.dataset.theme = current.theme;
  root.dataset.size = current.size;
  root.lang = current.lang;
}

export function getPrefs(): Prefs {
  return current;
}

export function setPrefs(change: Partial<Prefs>) {
  current = { ...current, ...change };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private window: keep it for this visit only */ }
  applyPrefs();
  listeners.forEach((l) => l());
}

export function onPrefs(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
