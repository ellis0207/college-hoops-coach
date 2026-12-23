/** Camera names, kept apart from the 3D engine so menus can list them without loading it. */
export type Camera = 'broadcast' | 'sideline' | 'baseline' | 'coach' | 'above';
export const CAMERAS: { id: Camera; label: string }[] = [
  { id: 'broadcast', label: 'Broadcast' }, { id: 'sideline', label: 'Courtside' }, { id: 'baseline', label: 'Baseline' }, { id: 'coach', label: 'Your bench' }, { id: 'above', label: 'Overhead' },
];
