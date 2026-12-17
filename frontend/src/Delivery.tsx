// How the items reach the camp: the donor brings them, or asks for a pickup on a day and at a time they choose.
import { t } from './i18n';
import { IconClock, IconHand, IconTruck } from './Icons';
import { getPrefs } from './prefs';

export type DeliveryValue = { mode: 'SELF' | 'PICKUP'; address: string; phone: string; day: string; window: string };

/** The pickup times a donor can ask for. The server offers the same four. */
export const PICKUP_WINDOWS = ['09:00-12:00', '12:00-15:00', '15:00-18:00', '18:00-21:00'];
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Today and the next six days. */
export function pickupDays(now = new Date()): { value: string; label: string }[] {
  const locale = { en: 'en-IN', hi: 'hi-IN', gu: 'gu-IN' }[getPrefs().lang] ?? 'en-IN';
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const date = d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    return { value: ymd(d), label: i === 0 ? `${t('k.today')} (${date})` : i === 1 ? `${t('k.tomorrow')} (${date})` : date };
  });
}
/** The times still possible on a day: a time that has ended today is not offered. */
export const windowsFor = (day: string, now = new Date()) => (day === ymd(now) ? PICKUP_WINDOWS.filter((w) => Number(w.slice(6, 8)) > now.getHours()) : PICKUP_WINDOWS);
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
        <button type="button" data-delivery="PICKUP" aria-pressed={value.mode === 'PICKUP'} className={value.mode === 'PICKUP' ? 'choice on' : 'choice'} onClick={() => set({ mode: 'PICKUP' })}>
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
