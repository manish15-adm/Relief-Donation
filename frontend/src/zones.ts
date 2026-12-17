// Danger zones for screens that are not the board: fetched once and refreshed every half minute.
import { useEffect, useState } from 'react';
import { api, type Zone } from './api';

export function useZones(everyMs = 30000): Zone[] {
  const [zones, setZones] = useState<Zone[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => api<Zone[]>('/zones').then((z) => alive && setZones(z)).catch(() => undefined);
    load();
    const timer = window.setInterval(load, everyMs);
    return () => { alive = false; window.clearInterval(timer); };
  }, [everyMs]);
  return zones;
}
