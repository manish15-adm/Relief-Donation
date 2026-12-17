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
  for (const d of pickupDays(now)) {
    const open = windowsFor(d.value, now);
    if (open.length) return { day: d.value, window: open[0] };
  }
  return { day: ymd(now), window: PICKUP_WINDOWS[0] };
}
export function newDelivery(address: string, phone: string): DeliveryValue {
  return { mode: 'SELF', address, phone, ...firstPickup() };
}
export const deliveryReady = (v: DeliveryValue) => v.mode === 'SELF'
  || (v.address.trim().length >= 8 && v.phone.trim().length >= 4 && !!v.day && windowsFor(v.day).includes(v.window));
/** The delivery part of an offer, as the server expects it. */
export function deliveryBody(v: DeliveryValue): Record<string, unknown> {
  return v.mode === 'PICKUP'
    ? { deliveryMode: 'PICKUP', pickupAddress: v.address, pickupPhone: v.phone, pickupDate: v.day, pickupWindow: v.window }
    : { deliveryMode: 'SELF' };
}

export function DeliveryChoice({ value, onChange, pickupOn = true, idPrefix = 'pickup' }: {
  value: DeliveryValue; onChange: (v: DeliveryValue) => void; pickupOn?: boolean; idPrefix?: string;
}) {
  if (!pickupOn) return null;
  const set = (patch: Partial<DeliveryValue>) => onChange({ ...value, ...patch });
  const days = pickupDays();
  const windows = windowsFor(value.day);
  const setDay = (day: string) => { const open = windowsFor(day); set({ day, window: open.includes(value.window) ? value.window : open[0] ?? '' }); };
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: '0.6rem 0 0' }}>
      <legend style={{ fontWeight: 600, padding: 0 }}>{t('d.how')}</legend>
      <div className="choices">
        <button type="button" data-delivery="SELF" aria-pressed={value.mode === 'SELF'} className={value.mode === 'SELF' ? 'choice on' : 'choice'} onClick={() => set({ mode: 'SELF' })}>
          <b><IconHand size={18} /> {t('d.self')}</b><span>{t('d.selfText')}</span>
        </button>
        <button type="button" data-delivery="PICKUP" aria-pressed={value.mode === 'PICKUP'} className={value.mode === 'PICKUP' ? 'choice on' : 'choice'} onClick={() => set({ mode: 'PICKUP', ...(!windowsFor(value.day).includes(value.window) ? firstPickup() : {}) })}>
          <b><IconTruck size={18} /> {t('d.pickup')}</b><span>{t('d.pickupText')}</span>
        </button>
      </div>
      {value.mode === 'PICKUP' && (
        <>
          <div className="form-row">
            <label>{t('d.pickupAddress')}<input id={`${idPrefix}-address`} autoComplete="street-address" value={value.address} onChange={(e) => set({ address: e.target.value })} maxLength={200} /></label>
            <label>{t('d.pickupPhone')}<input id={`${idPrefix}-phone`} inputMode="tel" value={value.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={20} /></label>
          </div>
          <div className="form-row pickup-when">
            <label><span><IconClock size={15} /> {t('k.day')}</span>
              <select id={`${idPrefix}-day`} value={value.day} onChange={(e) => setDay(e.target.value)}>
                {days.map((d) => <option key={d.value} value={d.value} disabled={windowsFor(d.value).length === 0}>{d.label}</option>)}
              </select>
            </label>
            <label>{t('k.time')}
              <select id={`${idPrefix}-window`} value={value.window} onChange={(e) => set({ window: e.target.value })}>
                {windows.length === 0 && <option value="">{t('k.noTime')}</option>}
                {windows.map((w) => <option key={w} value={w}>{windowLabel(w)}</option>)}
              </select>
            </label>
          </div>
          <p className="muted small">{t('k.hint')}</p>
        </>
      )}
    </fieldset>
  );
}
