// Small line icons drawn in SVG (no icon library needed).
type P = { size?: number };
const S = ({ size = 18, children }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
/** The mark: a tarpaulin sheet with its four eyelets, and a parcel that has found its place. */
export const Logo = ({size=38}:P)=>(<svg width={size} height={size} aria-hidden="true" viewBox="0 0 46 48" xmlns="http://www.w3.org/2000/svg">
<path d="M23 46C19 41 3 30 3 20a20 20 0 1140 0c0 10-16 21-20 26Z" fill="#2352cc"/>
<path d="M23 33C18 28 11 24 11 18a6.5 6.5 0 0112-3 6.5 6.5 0 0112 3c0 6-7 10-12 15Z" fill="white"/>
<circle cx="36" cy="8" r="7" fill="#ffa32e" stroke="#fff" strokeWidth="2"/></svg>);
export const IconType = (p: P) => <S {...p}><path d="M4 7V5h16v2M9 19h6M12 5v14" /></S>;
export const IconMic = (p: P) => <S {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></S>;
export const IconCamera = (p: P) => <S {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></S>;
export const IconPin = (p: P) => <S {...p}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></S>;
export const IconClock = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></S>;
export const IconTruck = (p: P) => <S {...p}><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></S>;
export const IconCheck = (p: P) => <S {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></S>;
export const IconInfo = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></S>;
export const IconLogout = (p: P) => <S {...p}><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></S>;
export const IconPlus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const IconMinus = (p: P) => <S {...p}><path d="M5 12h14" /></S>;
export const IconX = (p: P) => <S {...p}><path d="M6 6l12 12M18 6L6 18" /></S>;
export const IconBox = (p: P) => <S {...p}><path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" /></S>;
const IconFood = (p: P) => <S {...p}><path d="M4 11h16a8 8 0 0 1-16 0zM8 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4" /></S>;
const IconDrop = (p: P) => <S {...p}><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /></S>;
const IconTent = (p: P) => <S {...p}><path d="M12 4L3 20h18zM12 4v16M12 13l-3 7M12 13l3 7" /></S>;
const IconCross = (p: P) => <S {...p}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></S>;
const IconShirt = (p: P) => <S {...p}><path d="M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z" /></S>;

/** Item category for each standard relief item (matches the backend item list). */
const CATEGORY: Record<string, string> = {
  BREAD: 'Ready to eat', BISCUITS: 'Ready to eat', READY_MEALS: 'Ready to eat', DRY_SNACKS: 'Ready to eat', FRUIT: 'Ready to eat', COOKED_FOOD: 'Ready to eat',
  DRINKING_WATER: 'Water', WATER_TABLETS: 'Water',
  RICE: 'Dry rations', WHEAT_FLOUR: 'Dry rations', DAL: 'Dry rations', RATION_KIT: 'Dry rations', COOKING_OIL: 'Dry rations',
  BABY_FOOD: 'Baby care', MILK_POWDER: 'Baby care', DIAPERS: 'Baby care',
  SANITARY_PADS: 'Hygiene', SOAP: 'Hygiene', HYGIENE_KIT: 'Hygiene', BUCKETS: 'Hygiene', SANITIZER: 'Hygiene',
  BLANKETS: 'Shelter', MATS: 'Shelter', TARPAULIN: 'Shelter', UTENSILS: 'Shelter',
  TORCH: 'Light and power', CANDLES: 'Light and power', POWER_BANK: 'Light and power',
  FIRST_AID: 'Health', MOSQUITO_NETS: 'Health',
  NEW_CLOTHES: 'Clothing', OLD_CLOTHES: 'Clothing', SWEATERS: 'Clothing', WARM_CLOTHES: 'Clothing',
};
export const categoryOf = (code: string) => CATEGORY[code] ?? 'Other';
/** Ready-to-eat food and water come first: they are what a camp without gas or electricity needs first. */
export const CATEGORIES = ['Ready to eat', 'Water', 'Dry rations', 'Baby care', 'Hygiene', 'Shelter', 'Light and power', 'Health', 'Clothing'];
const CATEGORY_STYLE: Record<string, string> = {
  'Ready to eat': 'ready', Water: 'water', 'Dry rations': 'food', 'Baby care': 'baby', Hygiene: 'hygiene', Shelter: 'shelter',
  'Light and power': 'light', Health: 'health', Clothing: 'clothing',
};
const IconBread = (p: P) => <S {...p}><path d="M5 10a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4c0 1.300-.8 2-1.500 2.400V19H6.500v-6.600C5.800 12 5 11.300 5 10zM10 10v3M14 10v3" /></S>;
const IconSack = (p: P) => <S {...p}><path d="M9 3h6l-1.500 4c3.500 1.500 5.500 4.500 5.500 8a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5c0-3.500 2-6.500 5.500-8zM10.500 7h3M9.500 14h5" /></S>;
const IconBottle = (p: P) => <S {...p}><path d="M10 3h4v3l2 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3zM8 13h8M10 6h4" /></S>;
const IconSparkle = (p: P) => <S {...p}><path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM18.500 15.500l.7 2 .8.300 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></S>;
const IconBulb = (p: P) => <S {...p}><path d="M9 17h6M10 20.500h4M12 3a6 6 0 0 0-3.500 10.900c.6.500 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3z" /></S>;

function categoryIcon(cat: string, sz: number, code = '') {
  return code === 'BREAD' || (!code && cat === 'Ready to eat') ? <IconBread size={sz} /> : cat === 'Ready to eat' ? <IconFood size={sz} /> : cat === 'Water' ? <IconDrop size={sz} />
    : cat === 'Dry rations' ? <IconSack size={sz} /> : cat === 'Baby care' ? <IconBottle size={sz} /> : cat === 'Hygiene' ? <IconSparkle size={sz} />
      : cat === 'Shelter' ? <IconTent size={sz} /> : cat === 'Light and power' ? <IconBulb size={sz} /> : cat === 'Health' ? <IconCross size={sz} />
        : cat === 'Clothing' ? <IconShirt size={sz} /> : <IconBox size={sz} />;
}
/** Round coloured badge with the category's icon. */
export function ItemBadge({ code, size = 38 }: { code: string; size?: number }) {
  const cat = categoryOf(code);
  return <span className={`badge cat-${CATEGORY_STYLE[cat] ?? 'other'}`} style={{ width: size, height: size }} title={cat}>{categoryIcon(cat, size * 0.5, code)}</span>;
}
/** The same badge for a whole group of items. */
export function CategoryBadge({ category, size = 26 }: { category: string; size?: number }) {
  return <span className={`badge cat-${CATEGORY_STYLE[category] ?? 'other'}`} style={{ width: size, height: size }} aria-hidden="true">{categoryIcon(category, size * 0.56)}</span>;
}
/** The row of item groups: a picture, the name and how many items of that group are chosen. */
export function CategoryTabs({ value, onChange, counts }: { value: string; onChange: (c: string) => void; counts: Record<string, number> }) {
  return (
    <div className="cat-tabs" role="group" aria-label="Item groups">
      {CATEGORIES.map((c) => (
        <button type="button" key={c} className={value === c ? 'cat on' : 'cat'} aria-pressed={value === c} onClick={() => onChange(c)}>
          <CategoryBadge category={c} /><span>{c}</span>{counts[c] > 0 && <span className="cat-n" aria-label={`${counts[c]} chosen`}>{counts[c]}</span>}
        </button>
      ))}
    </div>
  );
}
export const IconPhone = (p: P) => <S {...p}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></S>;
export const IconEye = (p: P) => <S {...p}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></S>;
export const IconImage = (p: P) => <S {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 16l5-5 4 4 3-3 6 6" /><circle cx="15.5" cy="9" r="1.5" /></S>;
export const IconBook = (p: P) => <S {...p}><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7M8 11h7" /></S>;
export const IconAlert = (p: P) => <S {...p}><path d="M12 3l10 18H2zM12 10v5M12 18v.5" /></S>;
export const IconUsers = (p: P) => <S {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0 1 14 0M16 5a3.5 3.5 0 0 1 0 7M18 14a7 7 0 0 1 4 6" /></S>;
export const IconFlag = (p: P) => <S {...p}><path d="M5 21V4M5 4h12l-2 4 2 4H5" /></S>;
export const IconGlobe = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></S>;
export const IconShield = (p: P) => <S {...p}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></S>;
export const IconSplit = (p: P) => <S {...p}><path d="M4 12h6M10 12c3 0 3-6 6-6h4M10 12c3 0 3 6 6 6h4M17 3l3 3-3 3M17 15l3 3-3 3" /></S>;
export const IconHeart = (p: P) => <S {...p}><path d="M12 20s-7.5-4.6-7.5-10.200A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.800C19.5 15.4 12 20 12 20z" /></S>;
export const IconPlay = (p: P) => <S {...p}><path d="M7 4l13 8-13 8z" /></S>;
export const IconBell = (p: P) => <S {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21a2 2 0 0 0 4 0" /></S>;
export const IconHome = (p: P) => <S {...p}><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></S>;
export const IconMenu = (p: P) => <S {...p}><path d="M4 7h16M4 12h16M4 17h16" /></S>;
export const IconUser = (p: P) => <S {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></S>;
export const IconCog = (p: P) => <S {...p}><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100" /></S>;
export const IconBoard = (p: P) => <S {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></S>;
export const IconGift = (p: P) => <S {...p}><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0" /></S>;
export const IconList = (p: P) => <S {...p}><path d="M9 6h11M9 12h11M9 18h11M4.500 6h.5M4.500 12h.5M4.500 18h.5" /></S>;
export const IconArrow = (p: P) => <S {...p}><path d="M5 12h14M13 6l6 6-6 6" /></S>;
export const IconDownload = (p: P) => <S {...p}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></S>;
export const IconKey = (p: P) => <S {...p}><circle cx="8" cy="14" r="4" /><path d="M11 11l9-8M16 6l3 3M14 8l2 2" /></S>;
export const IconSwap = (p: P) => <S {...p}><path d="M4 8h14l-4-4M20 16H6l4 4" /></S>;
export const IconHand = (p: P) => <S {...p}><path d="M3 14l4-1 5 2h4a2 2 0 0 1 0 4h-5M3 20l4 1h7l7-5a2 2 0 0 0-3-2l-3 2M9 9a3 3 0 1 1 6 0c0 2-3 4-3 4s-3-2-3-4z" /></S>;
export const IconChart = (p: P) => <S {...p}><path d="M4 4v16h16M8 15l3-4 3 2 5-7" /></S>;
export const IconMail = (p: P) => <S {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></S>;
