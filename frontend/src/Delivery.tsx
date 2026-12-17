// How the items reach the camp: the donor brings them, or asks for a pickup on a day and at a time they choose.
import { t } from './i18n';
import { IconClock, IconHand, IconTruck } from './Icons';
import { getPrefs } from './prefs';

export type DeliveryValue = { mode: 'SELF' | 'PICKUP'; address: string; phone: string; day: string; window: string };

/** The pickup times a donor can ask for. The server offers the same four. */
export const PICKUP_WINDOWS = ['09:00-12:00', '12:00-15:00', '15:00-18:00', '18:00-21:00'];
// Pickup slots are based on Indian Standard Time, not the browser's local timezone.
const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});
function indiaParts(now: Date) {
  const parts = Object.fromEntries(indiaClock.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour };
}
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => {
  const i = indiaParts(d);
  return `${i.year}-${pad(i.month)}-${pad(i.day)}`;
};

/** Today and the next six days in the timezone used by the server. */
export function pickupDays(now = new Date()): { value: string; label: string }[] {
  const locale = { en: 'en-IN', hi: 'hi-IN', gu: 'gu-IN' }[getPrefs().lang] ?? 'en-IN';
  const i = indiaParts(now);
  return Array.from({ length: 7 }, (_, offset) => {
    // UTC calendar arithmetic avoids changes caused by the browser timezone or daylight saving.
    const d = new Date(Date.UTC(i.year, i.month - 1, i.day + offset));
    const date = d.toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
    return { value: d.toISOString().slice(0, 10), label: offset === 0 ? `${t('k.today')} (${date})` : offset === 1 ? `${t('k.tomorrow')} (${date})` : date };
  });
}
/** Only offer a window that has not ended in Indian Standard Time. */
export const windowsFor = (day: string, now = new Date()) => {
  const today = ymd(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) return [];
  return day === today
    ? PICKUP_WINDOWS.filter((w) => Number(w.slice(6, 8)) > indiaParts(now).hour)
    : PICKUP_WINDOWS;
};
export const windowLabel = (w: string) => w.replace('-', ' – ');

/** The first day and time a pickup can be asked for from now. */
export function firstPickup(now = new Date()): { day: string; window: string } {
