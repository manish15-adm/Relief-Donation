// Small pieces that show a danger zone next to a camp, a delivery or a need.
import type { Zone } from './api';
import { LEVEL_HELP, zoneTitle } from './geo';
import { IconAlert } from './Icons';

/** "Severe flood zone" as a coloured tag. */
export function DangerTag({ zone }: { zone: Zone }) {
  return <span className={`danger-tag ${zone.level.toLowerCase()}`} title={zone.name}><IconAlert size={13} /> {zoneTitle(zone)}</span>;
}

/** A short box that names the zone and says what to do. */
export function DangerNote({ zone, where }: { zone: Zone; where?: string }) {
  return (
    <div className={`danger-note ${zone.level.toLowerCase()}`} role="note">
      <IconAlert size={20} />
      <div>
        <b>{where ? `${where} is inside ` : ''}{zone.name}: {zoneTitle(zone)}</b>
        <span>{zone.advice || LEVEL_HELP[zone.level]}</span>
        {zone.advice ? <span>{LEVEL_HELP[zone.level]}</span> : null}
      </div>
    </div>
  );
}
