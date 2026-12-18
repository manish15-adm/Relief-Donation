// Small helper for calling the backend. The sign-in token is kept in the browser.
import { previewBackend } from './previewBackend';

export type Role = 'DONOR' | 'VOLUNTEER' | 'COORDINATOR' | 'ADMIN' | 'TRANSPORT';
export type User = {
  id: number; username: string; role: Role; displayName: string; organisation: string | null; isCorporate: boolean;
  phone: string | null; areaName: string | null; address: string | null; lat: number | null; lon: number | null;
  profileComplete: boolean; createdVia: string; partnerId: number | null;
};
export type DemoInfo = {
  showPassword: boolean; password: string; phoneSignIn: boolean; volunteerSignup: boolean; users: string[];
  partners?: { id: number; name: string; districts: string }[];
};

export type Need = {
  id: number; campId: number; campName: string; district: string; itemCode: string; itemName: string;
  unit: string; quantity: number; allocated: number; delivered: number; priority: string; status: string;
  note: string | null; postedBy: string; createdAt: string;
  peopleAffected: number | null; stockOnHand: number | null; requestedQuantity: number | null;
  verifiedByName: string | null; verifiedAt: string | null; verifyMethod: string | null; verifyNote: string | null;
  rejectReason: string | null; campStatus: string; campPeople: number; campLat: number; campLon: number;
  campAddress: string; campContactName: string | null; campContactPhone: string | null;
  hasProof: boolean; waitingMinutes: number;
};

export type Check = { level: 'ok' | 'warn' | 'info'; text: string };
export type Review = { need: Need; checks: Check[] };

export type Camp = {
  id: number; name: string; district: string; address: string; lat: number; lon: number; people: number;
  contactName: string | null; contactPhone: string | null; status: string; addedByName: string | null;
  state: string | null; addedAt: string | null;
};

export type Item = { code: string; name: string; unit: string; category: string; accepted: boolean; guidePerPerson?: number };

export type Route = { fromLat: number; fromLon: number; toLat: number; toLon: number; campId: number };
export type FeedItem = { kind: 'MATCH' | 'NEED' | 'DELIVERED'; text: string; at: string };
export type DistrictRow = { district: string; openNeeds: number; unitsMissing: number; urgent: number; needs: number };
export type ZoneLevel = 'WATCH' | 'WARNING' | 'SEVERE';
/** A danger zone: a circle on the map where it is not safe to go. campsInside counts verified camps inside it. */
export type Zone = {
  id: number; name: string; hazard: string; level: ZoneLevel; lat: number; lon: number; radiusKm: number;
  advice: string | null; active: boolean; since: string; campsInside: number; campNames: string;
};
export type BoardData = {
  needs: Need[]; total: number; met: number; unmet: number; updatedAt: string; routes: Route[]; feed: FeedItem[];
  districts: DistrictRow[]; zones: Zone[];
};

export type Allocation = {
  id: number; needId: number; campName: string; campAddress: string; campLat: number; campLon: number;
  quantity: number; distanceKm: number; slotStart: string | null; slotEnd: string | null; status: string;
  needQuantity: number; needDelivered: number; nearMatch: boolean; neededItemName: string;
  decisionNote: string | null; pickupStatus: string | null; partnerName: string | null; partnerPhone: string | null;
  campContactName: string | null; campContactPhone: string | null;
};

export type OfferLine = {
  id: number; itemCode: string; itemName: string; unit: string; quantity: number; quantityEstimated: boolean;
  accepted: boolean; matchedQty: number; status: string; allocations: Allocation[];
};

export type OpenNeed = {
  id: number; campId: number; campName: string; district: string; campAddress: string; campLat: number; campLon: number;
  itemCode: string; itemName: string; unit: string; remaining: number; quantity: number; priority: string; distanceKm: number;
};

/**
 * Standby stock: something a donor offered that no camp needed then. ASKED means a camp needs it now and the
 * donor is asked whether they can still give it; the camp fields are filled in then.
 */
export type Standby = {
  id: number; offerId: number; itemCode: string; itemName: string; unit: string; quantity: number;
  status: 'WAITING' | 'ASKED' | 'GIVEN' | 'WITHDRAWN'; areaName: string | null; createdAt: string; donorName: string;
  needId: number | null; campName: string | null; campAddress: string | null; needRemaining: number | null;
  priority: string | null; distanceKm: number | null; askedAt: string | null; deliveryMode: string;
};
export type StandbyOverview = {
  items: Standby[]; totals: { itemCode: string; itemName: string; unit: string; quantity: number; donors: number; asked: number }[];
};

export type Offer = {
  id: number; donorName: string; channel: string; language: string; method: string; rawText: string;
  areaName: string; corporate: boolean; redirectMessage: string | null; createdAt: string;
  deliveryMode: 'SELF' | 'PICKUP'; pickupAddress: string | null; lines: OfferLine[]; suggestions: OpenNeed[];
  pickupWhen: string | null; standby: Standby[];
};

/** What the server understood from a photo, spoken or typed words, before anything is saved. */
export type AnalysedLine = {
  itemCode: string; itemName: string; unit: string; quantity: number; quantityEstimated: boolean; accepted: boolean;
  neededNow: number; camps: number;
};
export type Analysis = { channel: string; language: string; method: string; photoChecked: boolean; lines: AnalysedLine[] };

export type Delivery = {
  id: number; donorName: string; donorPhone: string | null; donorArea: string | null; campName: string;
  itemName: string; unit: string; quantity: number; slotStart: string | null; slotEnd: string | null; status: string;
  deliveryMode: string; pickupStatus: string | null; partnerId: number | null; partnerName: string | null;
  nearMatch: boolean; neededItemName: string; pickupWhen: string | null;
};

export type Proposal = {
  id: number; offerId: number; donorName: string; donorArea: string | null; offeredItemName: string; unit: string;
  quantity: number; needId: number; neededItemName: string; campName: string; district: string; needRemaining: number;
  priority: string; distanceKm: number | null; createdAt: string; guidance: string | null; deliveryMode: string;
  rawText: string | null;
};

export type Pickup = {
  id: number; trackingCode: string; donorName: string; pickupAddress: string | null; pickupPhone: string | null;
  donorArea: string | null; itemName: string; unit: string; quantity: number; campName: string; campAddress: string;
  campLat: number; campLon: number; campContactName: string | null; campContactPhone: string | null;
  slotStart: string | null; slotEnd: string | null; pickupStatus: string; status: string; partnerId: number | null;
  partnerName: string | null; pickupWhen: string | null;
};
export type Partner = { id: number; name: string; kind: string; phone: string | null; districts: string; active: boolean; openJobs: number; hasActiveUser?: boolean };

export type Note = { id: number; kind: string; body: string; link: string | null; at: string; unread: boolean };
export type Work = { reviews: number; proposals: number; registrations: number; pickups: number; locations: number; standby: number };
export type UrgentNeed = { id: number; text: string; waitingMinutes: number };
export type Inbox = { unread: number; items: Note[]; work: Work; urgent: UrgentNeed[] };

export type UserRow = {
  id: number; username: string; role: Role; displayName: string; organisation: string | null; phone: string | null;
  areaName: string | null; active: boolean; approval: string; createdVia: string; createdAt: string;
  lastLoginAt: string | null; offers: number; partnerName: string | null;
};

export type AppConfig = {
  mapTileUrl: string; mapAttribution: string; googleMapsKey: string; features: Record<string, boolean>; demoMode: boolean;
};

const TOKEN_KEY = 'uc61.token';

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage not available: stay signed in for this tab only */ }
  memoryToken = token;
}
let memoryToken: string | null = null;
const currentToken = () => memoryToken ?? getToken();

// Offline preview build of the screens only (VITE_PREVIEW=true). Always false in the deployed system.
export const PREVIEW = import.meta.env.VITE_PREVIEW === 'true';

/** After something was saved, the notification bar looks for new messages straight away. */
function notifyChanged() {
  window.setTimeout(() => window.dispatchEvent(new Event('uc61-changed')), 350);
}

/** Sign-in calls: a 401 here means a wrong password, not an expired sign-in. */
const OPEN_CALLS = ['/auth/login', '/auth/donor', '/auth/register'];

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  if (PREVIEW && previewBackend) {
    const r = await previewBackend(path, options.method ?? 'GET', options.body, currentToken());
    if (!r.ok) {
      if (r.status === 401 && !OPEN_CALLS.includes(path)) { setToken(null); window.dispatchEvent(new Event('uc61-signed-out')); }
      throw new Error((r.data as { error: string }).error);
    }
    if (options.method && options.method !== 'GET' && !path.startsWith('/auth/inbox')) notifyChanged();
    return r.data as T;
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = currentToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    // No answer at all: the network is down or the server cannot be reached. The top of the page says so.
    window.dispatchEvent(new CustomEvent('uc61-connection', { detail: false }));
    throw new Error('No connection to the server. Please check your internet and try again.');
  }
  window.dispatchEvent(new CustomEvent('uc61-connection', { detail: true }));
  if (res.ok && options.method && options.method !== 'GET' && !path.startsWith('/auth/inbox')) notifyChanged();
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && !OPEN_CALLS.includes(path)) {
      setToken(null);
      window.dispatchEvent(new Event('uc61-signed-out'));
    }
    const message = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

let configPromise: Promise<AppConfig> | null = null;
/** Settings from the server (map, feature switches), fetched once per sign-in. */
export function resetConfig() { configPromise = null; }
export function getConfig(): Promise<AppConfig> {
  if (!configPromise) {
    configPromise = api<AppConfig>('/config').catch(() => {
      configPromise = null;
      return {
        mapTileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', mapAttribution: '© OpenStreetMap contributors',
        googleMapsKey: '', features: {}, demoMode: false,
      };
    });
  }
  return configPromise;
}
