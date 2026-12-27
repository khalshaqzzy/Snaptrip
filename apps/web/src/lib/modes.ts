import type { TravelMode } from '@snaptrip/shared';
import type { ObjectName } from '../ui/objects.js';

export const MODES: Record<TravelMode, { label: string; by: string; object: ObjectName }> = {
  DRIVE: { label: 'Car or taxi', by: 'by car', object: 'car' },
  TRANSIT: { label: 'Train and bus', by: 'by train or bus', object: 'train' },
  TWO_WHEELER: { label: 'Scooter or ojek', by: 'by scooter', object: 'scooter' },
  WALK: { label: 'On foot', by: 'on foot', object: 'shoe' },
  BICYCLE: { label: 'Bicycle', by: 'by bicycle', object: 'bike' },
  CUSTOM: { label: 'Boat or private driver', by: 'by boat or private driver', object: 'boat' },
};
export const MODE_LIST = Object.keys(MODES) as TravelMode[];
/** "By scooter", for a line of its own. */
export const byMode = (mode: TravelMode) => MODES[mode].by.replace(/^./, (c) => c.toUpperCase());
