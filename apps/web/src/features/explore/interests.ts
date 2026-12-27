import type { ObjectName } from '../../ui/objects.js';

/** What travelers look for in a trip. The tag is what stories and briefs store. */
export const INTERESTS: readonly { tag: string; label: string; icon: ObjectName }[] = [
  { tag: 'nature', label: 'Nature', icon: 'mountain' },
  { tag: 'islands', label: 'Islands', icon: 'boat' },
  { tag: 'beach', label: 'Beach', icon: 'beach' },
  { tag: 'culture', label: 'Culture', icon: 'gate' },
  { tag: 'food', label: 'Food', icon: 'bowl' },
  { tag: 'coffee', label: 'Coffee', icon: 'cup' },
  { tag: 'city', label: 'City', icon: 'train' },
  { tag: 'slow travel', label: 'Slow travel', icon: 'palm' },
];
