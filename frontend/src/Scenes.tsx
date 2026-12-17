// Drawn pictures of disaster and relief work, and the strip that scrolls them across the page.
// They are drawings, not photographs: no real person or place is shown. To use your own photographs instead,
// put them into frontend/public/slides and list their names in slides.json there (see the README in that folder).
import { useEffect, useState } from 'react';
import { PREVIEW } from './api';
import floodImage from './relief-images/flood.webp';
import cycloneImage from './relief-images/cyclone.webp';
import campImage from './relief-images/camp.webp';
import campMotion from './relief-images/camp-motion.webp';
import givingImage from './relief-images/giving.webp';
import givingMotion from './relief-images/giving-motion.webp';
import deliveryImage from './relief-images/delivery.webp';
import thanksImage from './relief-images/thanks.webp';
import courierImage from './relief-images/courier.webp';

const galleryImages = { flood: floodImage, cyclone: cycloneImage, camp: campImage, supplies: givingImage, delivery: deliveryImage, thanks: thanksImage };
const galleryMotion: Partial<Record<Kind, string>> = { camp: campMotion, supplies: givingMotion };
export function Artwork({ kind }: { kind: Kind }) {
  return <img className="relief-photo" src={kind === 'delivery' ? courierImage : galleryImages[kind]} alt="" loading="lazy" width="756" height="504" />;
}


type Kind = 'flood' | 'cyclone' | 'camp' | 'supplies' | 'delivery' | 'thanks';
const person = (x: number, y: number, body: string, s = 1, key?: string) => (
  <g key={key} transform={`translate(${x} ${y}) scale(${s})`}>
    <circle cx="0" cy="-22" r="5.500" fill="#8D5B3F" />
    <path d="M-6 -15 h12 l2 22 h-16z" fill={body} />
    <path d="M-4 7 v12 M4 7 v12" stroke="#3B2A1E" strokeWidth="3.500" strokeLinecap="round" />
  </g>
);
const box = (x: number, y: number, w: number, h: number, fill: string, key?: string) => (
  <g key={key}><rect x={x} y={y} width={w} height={h} rx="2" fill={fill} stroke="#7A4A12" strokeWidth="1.500" /><path d={`M${x + w / 2} ${y} v${h}`} stroke="#7A4A12" strokeWidth="1.500" opacity=".5" /></g>
);

/** One drawn scene, 480 by 270. */
export function SceneArt({ kind }: { kind: Kind }) {
  const common = { viewBox: '0 0 480 270', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': true, focusable: false } as const;
  if (kind === 'flood') {
    return (
      <svg {...common} className="art">
        <rect width="480" height="270" fill="#7E9BAE" />
        <path d="M-20 70 q60 -40 130 -10 q50 -35 120 -5 q70 -30 150 0 q60 -20 120 10 V0 H-20z" fill="#5E7C91" />
        <g className="art-rain" stroke="#DCEBF3" strokeWidth="2" strokeLinecap="round" opacity=".7">
          {Array.from({ length: 16 }, (_, i) => <path key={i} d={`M${20 + i * 30} ${10 + (i % 4) * 22} l-8 22`} />)}
        </g>
        <path d="M60 180 v-52 l44 -34 l44 34 v52z" fill="#E9D8B4" /><path d="M52 130 l52 -40 l52 40" fill="none" stroke="#A4472B" strokeWidth="9" strokeLinejoin="round" />
        <rect x="94" y="140" width="20" height="20" fill="#6E8796" />
        <path d="M300 185 v-70 l52 -36 l52 36 v70z" fill="#F1E3C4" /><path d="M290 118 l62 -43 l62 43" fill="none" stroke="#8C3B22" strokeWidth="10" strokeLinejoin="round" />
        <rect x="322" y="126" width="22" height="24" fill="#6E8796" /><rect x="362" y="126" width="22" height="24" fill="#6E8796" />
        <path d="M200 170 v-30 l-14 0 l22 -34 l22 34 h-14 v30z" fill="#3F7D58" />
        <g className="art-water">
          <path d="M-40 176 q30 -12 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V280 H-40z" fill="#3C7FA6" />
          <path d="M-40 200 q30 -10 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V280 H-40z" fill="#2B6A90" />
        </g>
        <g className="art-boat">
          <path d="M150 206 h120 l-18 26 h-84z" fill="#F28C1B" /><path d="M150 206 h120" stroke="#fff" strokeWidth="4" />
          {person(186, 204, '#0B7A85', 0.9)}{person(212, 204, '#FFF4E2', 0.9)}{person(238, 204, '#E5493A', 0.9)}
        </g>
      </svg>
    );
  }
  if (kind === 'cyclone') {
    return (
      <svg {...common} className="art">
        <rect width="480" height="270" fill="#566574" />
        <g className="art-spin" style={{ transformOrigin: '330px 86px' }}>
          <path d="M330 86 m-64 0 a64 64 0 0 1 104 -50 a44 44 0 0 0 -70 44 a26 26 0 0 0 44 14 a44 44 0 0 1 -72 14 a64 64 0 0 0 100 -8 a64 64 0 0 1 -106 -14z" fill="#DDE5EA" opacity=".85" />
          <circle cx="330" cy="86" r="9" fill="#566574" />
        </g>
        <path d="M0 210 q60 -18 120 0 t120 0 t120 0 t120 0 V270 H0z" fill="#C9A66B" />
        <g className="art-palm" style={{ transformOrigin: '110px 214px' }}>
          <path d="M110 214 q14 -60 44 -96" fill="none" stroke="#6B4A2B" strokeWidth="8" strokeLinecap="round" />
          <path d="M154 118 q40 -22 70 2 M154 118 q44 -4 60 30 M154 118 q20 -40 58 -40 M154 118 q-6 -34 22 -52" fill="none" stroke="#2F7D4F" strokeWidth="7" strokeLinecap="round" />
        </g>
        <g className="art-palm" style={{ transformOrigin: '46px 222px', animationDelay: '-.6s' }}>
          <path d="M46 222 q10 -44 34 -70" fill="none" stroke="#6B4A2B" strokeWidth="6" strokeLinecap="round" />
          <path d="M80 152 q30 -16 52 2 M80 152 q32 -2 44 24 M80 152 q14 -30 44 -30" fill="none" stroke="#3B8F5C" strokeWidth="6" strokeLinecap="round" />
        </g>
        <path d="M250 214 v-40 l34 -24 l34 24 v40z" fill="#E9D8B4" /><path d="M244 176 l40 -28 l40 28" fill="none" stroke="#8C3B22" strokeWidth="8" strokeLinejoin="round" />
        <g className="art-water"><path d="M-40 232 q30 -22 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V280 H-40z" fill="#2B6A90" /></g>
        <g className="art-leaves" fill="#8FBF7A"><path d="M210 70 l12 -4 l-4 10z" /><path d="M250 120 l10 -6 l-2 11z" /><path d="M400 150 l12 -3 l-5 10z" /><path d="M180 150 l9 -6 l-1 10z" /></g>
      </svg>
    );
  }
  if (kind === 'camp') {
    return (
      <svg {...common} className="art">
        <rect width="480" height="270" fill="#FFD9A0" />
        <circle cx="390" cy="70" r="30" fill="#FFB347" className="art-sun" />
        <path d="M0 190 q120 -50 240 -10 t240 -10 V270 H0z" fill="#9CC38A" /><path d="M0 214 q120 -20 240 0 t240 0 V270 H0z" fill="#7FB070" />
        <path d="M40 214 l70 -86 l70 86z" fill="#0B7A85" /><path d="M110 128 v86" stroke="#fff" strokeWidth="3" /><path d="M94 214 l16 -34 l16 34z" fill="#06454C" />
        <path d="M190 220 l60 -72 l60 72z" fill="#F28C1B" /><path d="M250 148 v72" stroke="#fff" strokeWidth="3" /><path d="M236 220 l14 -28 l14 28z" fill="#8A4A00" />
        <path d="M318 214 l50 -60 l50 60z" fill="#FFF4E2" stroke="#C9A66B" strokeWidth="2" /><path d="M368 154 v60" stroke="#C9A66B" strokeWidth="2" />
        <path d="M250 148 v-34" stroke="#5B3A1A" strokeWidth="3" /><path className="art-flag" d="M250 114 h30 l-8 9 l8 9 h-30z" fill="#E5493A" />
        <rect x="352" y="186" width="32" height="5" fill="#E5493A" /><rect x="365" y="173" width="6" height="31" fill="#E5493A" />
        {person(150, 232, '#E5493A')}{person(176, 236, '#FFF4E2', 0.8)}{person(330, 236, '#0B7A85')}{person(436, 234, '#F28C1B', 0.9)}
      </svg>
    );
  }
  if (kind === 'supplies') {
    return (
      <svg {...common} className="art">
        <rect width="480" height="270" fill="#CDEBEA" />
        <path d="M0 214 H480 V270 H0z" fill="#E8D3A8" />
        {box(40, 156, 66, 58, '#F7B267', 'a')}{box(110, 156, 66, 58, '#FFD08A', 'b')}{box(74, 98, 66, 58, '#F28C1B', 'c')}{box(180, 170, 54, 44, '#FFD08A', 'd')}
        <path d="M58 178 h30 M128 178 h30 M92 120 h30" stroke="#7A4A12" strokeWidth="4" strokeLinecap="round" />
        <path d="M94 136 a6 9 0 0 1 12 0 a6 6 0 0 1 -12 0z" fill="#2B6A90" /><path d="M60 196 h10 v8 h-10z M136 192 l8 12 h-16z" fill="#0B7A85" />
        {person(300, 226, '#0B7A85', 1.25)}{person(386, 228, '#E5493A', 1.2)}{person(424, 236, '#FFB347', 0.8)}
        <g className="art-give">{box(326, 178, 36, 30, '#F28C1B', 'g')}</g>
        <path d="M312 198 h16 M364 198 h14" stroke="#8D5B3F" strokeWidth="5" strokeLinecap="round" />
        <g className="art-heart"><path d="M344 150 c-10 -8 -15 -15 -9 -21 c5 -5 9 -1 9 -1 s4 -4 9 1 c6 6 1 13 -9 21z" fill="#E5493A" /></g>
      </svg>
    );
  }
  if (kind === 'delivery') {
    return (
      <svg {...common} className="art">
        <rect width="480" height="270" fill="#BFE5E8" />
        <path d="M0 170 q70 -60 150 -20 t170 -20 t160 30 V270 H0z" fill="#8FC7A0" /><path d="M0 196 q120 -30 240 0 t240 -6 V270 H0z" fill="#6FB083" />
        <path d="M0 232 H480 V270 H0z" fill="#5B6770" /><path className="art-road" d="M0 251 H480" stroke="#FFE6C7" strokeWidth="4" strokeDasharray="22 16" />
        <path d="M396 196 l30 -38 l30 38z" fill="#F28C1B" /><path d="M426 158 v38" stroke="#fff" strokeWidth="2" />
        <g className="art-pin"><path d="M426 122 c-11 0 -18 8 -18 17 c0 13 18 28 18 28 s18 -15 18 -28 c0 -9 -7 -17 -18 -17z" fill="#E5493A" /><circle cx="426" cy="139" r="6" fill="#fff" /></g>
        <g className="art-truck">
          <rect x="60" y="184" width="104" height="52" rx="5" fill="#FFF4E2" stroke="#C9A66B" strokeWidth="2" /><path d="M164 200 h30 l22 20 v16 h-52z" fill="#0B7A85" />
          <path d="M170 206 h20 l12 12 h-32z" fill="#BFE5E8" /><path d="M98 198 h28 M112 196 v28" stroke="#E5493A" strokeWidth="7" />
          <circle cx="92" cy="240" r="12" fill="#2A1B0E" /><circle cx="92" cy="240" r="5" fill="#C9A66B" /><circle cx="186" cy="240" r="12" fill="#2A1B0E" /><circle cx="186" cy="240" r="5" fill="#C9A66B" />
        </g>
      </svg>
    );
  }
  return (
    <svg {...common} className="art">
      <rect width="480" height="270" fill="#FFE6C7" />
      <circle cx="240" cy="120" r="150" fill="#FFD08A" opacity=".5" />
      <path d="M0 220 H480 V270 H0z" fill="#F0D9B3" />
      {person(150, 228, '#0B7A85', 1.4)}{person(210, 232, '#F28C1B', 1.2)}{person(270, 236, '#E5493A', 0.9)}{person(318, 230, '#2F7D4F', 1.3)}{person(374, 236, '#FFB347', 0.85)}
      <g className="art-heart" style={{ transformOrigin: '240px 96px' }}><path d="M240 132 c-34 -26 -50 -48 -32 -68 c16 -16 32 -2 32 -2 s16 -14 32 2 c18 20 2 42 -32 68z" fill="#E5493A" /></g>
      <g className="art-leaves" fill="#F28C1B"><circle cx="120" cy="70" r="5" /><circle cx="370" cy="60" r="6" /><circle cx="410" cy="130" r="4" /><circle cx="80" cy="140" r="4" /></g>
    </svg>
  );
}

const SLIDES: { kind: Kind; title: string; text: string }[] = [
  { kind: 'flood', title: 'When the water rises', text: 'Families leave home with almost nothing.' },
  { kind: 'cyclone', title: 'When the storm hits', text: 'Roads close and power fails for days.' },
  { kind: 'camp', title: 'Relief camps open', text: 'Each camp says exactly what it needs.' },
  { kind: 'supplies', title: 'People want to help', text: 'Every offer is matched to a real need.' },
  { kind: 'delivery', title: 'Help reaches the right place', text: 'A camp and a time, or a pickup from your door.' },
  { kind: 'thanks', title: 'And you are told', text: 'A thank-you when the camp has received it.' },
];

/** The team's own photographs, if any are listed in /slides/slides.json (position 1 replaces the first drawing, and so on). */
let ownPhotos: Promise<string[]> | null = null;
function loadOwnPhotos(): Promise<string[]> {
  if (PREVIEW) return Promise.resolve([]);
  if (!ownPhotos) {
    ownPhotos = fetch('/slides/slides.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { photos: [] }))
      .then((d: { photos?: unknown }) => (Array.isArray(d.photos) ? d.photos : []).map((n) => (typeof n === 'string' && /^[\w-]+\.(jpe?g|png|webp)$/i.test(n) ? n : '')))
      .catch(() => []);
  }
  return ownPhotos;
}

function Slide({ slide, photo, moving }: { slide: (typeof SLIDES)[number]; photo: string; moving: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <figure className="slide">
      {photo && !broken ? <img src={`/slides/${photo}`} alt="" loading="lazy" onError={() => setBroken(true)} /> : <img src={(moving && galleryMotion[slide.kind]) || galleryImages[slide.kind]} alt="" loading="lazy" />}
      <figcaption><b>{slide.title}</b><span>{slide.text}</span></figcaption>
    </figure>
  );
}

/** A strip of pictures that keeps moving across the page. It can be paused, and stands still for people who ask for less motion. */
export function ReliefSlides() {
  const [paused, setPaused] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  const stopped = paused || reduced;
  useEffect(() => { let alive = true; loadOwnPhotos().then((p) => { if (alive) setPhotos(p); }); return () => { alive = false; }; }, []);
  return (
    <div className={stopped ? 'slides paused' : 'slides'} role="group" aria-label="Pictures: from disaster to delivered help">
      <div className="slides-track">
        {[0, 1].map((copy) => (
          <div className="slides-set" key={copy} aria-hidden={copy === 1}>
            {SLIDES.map((s, i) => <Slide key={s.kind} slide={s} photo={photos[i] ?? ''} moving={!stopped} />)}
          </div>
        ))}
      </div>
      <button type="button" className="slides-pause" aria-pressed={stopped} disabled={reduced} onClick={() => setPaused((p) => !p)}>{reduced ? 'Reduced motion' : paused ? 'Play pictures' : 'Pause pictures'}</button>
    </div>
  );
}
