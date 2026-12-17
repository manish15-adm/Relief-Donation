import { getPrefs } from './prefs';
import { STR, type StrKey } from './strings';

const INDEX = { en: 0, hi: 1, gu: 2 } as const;
export const LANGUAGES = [
  { id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }, { id: 'gu', label: 'ગુજરાતી' },
] as const;

/** The text for a key in the language the person chose. {name} parts are filled from vars. */
export function t(key: StrKey, vars?: Record<string, string | number>): string {
  const entry = (STR as Record<string, readonly string[]>)[key];
  if (!entry) return String(key).split('.').pop() ?? '';
  let text: string = entry[INDEX[getPrefs().lang]] || entry[0];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value));
  }
  return text;
}
