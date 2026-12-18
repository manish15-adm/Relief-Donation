import { IconCamera, IconCheck, IconImage, IconTruck } from './Icons';
import { ModuleVisual } from './ModuleVisual';
/** Shared page layout: a heading on a strip of tarpaulin, then the page content overlapping its hem. */
export function Page({ kicker, title, sub, extra, aside, children, visualTab }: {
  kicker?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; extra?: React.ReactNode;
  aside?: React.ReactNode; children: React.ReactNode; visualTab?: string;
}) {
  return (
    <>
      <div className="band">
        <div className="wrap band-in">
          <div className="band-text">
            {kicker && <div className="kicker">{kicker}</div>}
            <h1>{title}</h1>
            {sub && <p>{sub}</p>}
          </div>
          {aside && <div className="band-aside">{aside}</div>}
          <ModuleVisual tab={visualTab} />
        </div>
        {extra && <div className="wrap band-extra">{extra}</div>}
      </div>
      <div className="wrap page-body">{children}</div>
    </>
  );
}

/** A small progress strip for forms: which parts are filled in, with a van that drives along as they are. */
export function Progress({ steps, doneText }: { steps: [string, boolean][]; doneText?: string }) {
  const done = steps.filter(([, ok]) => ok).length;
  const share = Math.round((done / steps.length) * 100);
  return (
    <div className={done === steps.length ? 'progress all' : 'progress'} role="group" aria-label={`${done} of ${steps.length} parts filled in`}>
      <div className="progress-bar" aria-hidden="true"><i style={{ width: `${share}%` }} /><span className="progress-van" style={{ left: `${share}%` }}><IconTruck size={15} /></span></div>
      <ol>
        {steps.map(([label, ok]) => <li key={label} className={ok ? 'ok' : ''}>{ok ? <IconCheck size={13} /> : <span className="progress-dot" />}{label}</li>)}
        {doneText && done === steps.length && <li className="ok all">{doneText}</li>}
      </ol>
    </div>
  );
}

/**
 * Choosing a photo: from the gallery or files, or (on a phone) straight from the camera. The file input with
 * the given id takes a photo that is already on the device.
 */
export function PhotoPick({ id, preview, name, hint, takeLabel, galleryLabel, onFile }: {
  id: string; preview: string; name: string; hint: string; takeLabel: string; galleryLabel: string; onFile: (f: File | null) => void;
}) {
  return (
    <div className={preview ? 'drop has' : 'drop'}>
      {preview ? <img src={preview} alt="The photo you chose" /> : <IconCamera size={28} />}
      <span className="drop-name">{name || hint}</span>
      <div className="drop-actions">
        <label className="pick-btn camera"><IconCamera size={17} /> {takeLabel}
          <input type="file" id={`${id}-camera`} accept="image/*" capture="environment" onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
        <label className="pick-btn"><IconImage size={17} /> {galleryLabel}
          <input type="file" id={id} accept="image/jpeg,image/png,image/webp" onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
      </div>
    </div>
  );
}

export function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty">{icon}<h3>{title}</h3><p>{text}</p></div>;
}

/** A dialog in the middle of the screen. Escape closes it. */
export function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="guide-shade mid" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className={wide ? 'modal wide' : 'modal'} onClick={(e) => e.stopPropagation()}>
        <div className="row spread gap"><h2>{title}</h2><button className="icon-btn" aria-label="Close" autoFocus onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** Turns rows into a CSV file. In the Claude preview, where downloads are blocked, it copies the text instead. */
export function exportCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]): string {
  const preview = import.meta.env.VITE_PREVIEW === 'true';
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // A leading = + - @ would be run as a formula by a spreadsheet, so it is made plain text.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  if (preview) {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    return text;
  }
  try {
    const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch { navigator.clipboard?.writeText(text).catch(() => undefined); }
  return text;
}
