import { useEffect, useRef, useState } from 'react';
import { getPrefs } from './prefs';
import { useRoute } from './router';
import './module-visual.css';

// Illustrative, AI-generated images from the project's previously prepared image collection.
// These images are decorative context only: never evidence of an actual camp, person or delivery.
const assets = import.meta.glob('./module-images/*.webp', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
const images: Record<string, string> = {
  'explore-needs': 'camp', 'board': 'camp', 'command-centre': 'truck', 'donate': 'handover', 'donate:TEXT': 'handover', 'donate:VOICE': 'water',
  'donate:PHOTO': 'hygiene', 'donate:LIST': 'packing', 'donate:match': 'blankets',
  'donor-dashboard': 'community', 'my-donations': 'received', 'post-need': 'camp', 'verify': 'hygiene',
  'verify:needs': 'hygiene', 'verify:near': 'warm-clothes', 'verify:places': 'shelter',
  'deliveries': 'truck', 'deliveries:SCHEDULED': 'truck', 'deliveries:DELIVERED': 'received',
  'deliveries:CANCELLED': 'rain', 'pickups': 'collection', 'zones': 'safety', 'standby': 'packing',
  'users': 'team', 'users:ALL': 'team', 'users:DONOR': 'handover', 'users:VOLUNTEER': 'hygiene',
  'users:COORDINATOR': 'shelter', 'users:TRANSPORT': 'courier', 'users:ADMIN': 'team',
  'system': 'team', 'system:status': 'team', 'system:sim': 'collection', 'system:ai': 'packing',
  'system:settings': 'shelter', 'system:messages': 'lantern', 'system:audit': 'truck',
  'account': 'community', 'sign-in': 'handover', 'sign-in:donor': 'handover', 'sign-in:staff': 'team',
  'register': 'team', 'register:VOLUNTEER': 'hygiene', 'register:TRANSPORT': 'courier', 'register:COORDINATOR': 'shelter',
  'how-it-works': 'packing', 'results': 'recovery', 'help': 'help', 'accessibility': 'accessible', 'privacy': 'community',
};
const caption = { en: 'AI-generated illustrative scene', hi: 'AI से निर्मित उदाहरण चित्र', gu: 'AI દ્વારા બનાવેલું ઉદાહરણ ચિત્ર' };
const playText = { en: 'Animate', hi: 'चलाएँ', gu: 'ચલાવો' };
const pauseText = { en: 'Show still', hi: 'स्थिर चित्र', gu: 'સ્થિર ચિત્ર' };
const labels = getPrefs;

function Picture({ name, variant }: { name: string; variant: 'header' | 'public' | 'card' }) {
  const [moving, setMoving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [motionAllowed, setMotionAllowed] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { setMotionAllowed(!query.matches); if (query.matches) setMoving(false); };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const still = assets[`./module-images/${name}.webp`];
  const animated = assets[`./module-images/${name}-motion.webp`];
  const lang = labels().lang;
  if (!still) return null;
  return (
    <figure className={`module-visual module-visual--${variant}`} data-module-image={name}>
      <img src={moving && motionAllowed && animated ? animated : still} alt="" loading="lazy" decoding="async" width="756" height="504" />
      <figcaption>
        <span title={caption[lang]} aria-label={caption[lang]}>{lang==='hi'?'चित्र':lang==='gu'?'ચિત્ર':'Illustration'}</span>
        <button type="button" onClick={()=>dialog.current?.showModal()} aria-label="View full illustration">View image ↗</button>
        {animated && motionAllowed && <button type="button" aria-pressed={moving} onClick={() => setMoving(v => !v)}>{moving ? pauseText[lang] : playText[lang]}</button>}
      </figcaption>
      <dialog ref={dialog} className="module-image-dialog" onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}}>
        <button type="button" className="module-close" onClick={()=>dialog.current?.close()} autoFocus aria-label="Close illustration">×</button>
        <img src={still} alt="Illustrative relief scene" />
        <p>{caption[lang]}</p>
      </dialog>
    </figure>
  );
}

export function ModuleVisual({ scene, tab, variant = 'header' }: { scene?: string; tab?: string; variant?: 'header' | 'public' | 'card' }) {
  const route = useRoute();
  const key = scene ?? route;
  const name = (tab && images[`${key}:${tab}`]) || images[key];
  return name ? <Picture key={`${key}:${tab ?? ''}:${name}`} name={name} variant={variant} /> : null;
}
