import { create } from 'zustand';

/**
 * Your own pictures for coaches (1.17). They are shrunk, kept in this browser and used in place of the drawn face
 * everywhere. Nothing is uploaded, and they are not part of a save.
 */

const KEY = 'college-hoops-coach:photos';
const SIZE = 160;

function read(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}

interface Photos { byName: Record<string, string>; put: (name: string, url: string | null) => boolean }
export const usePhotos = create<Photos>((set, get) => ({
  byName: read(),
  put: (name, url) => {
    const byName = { ...get().byName };
    if (url) byName[name] = url; else delete byName[name];
    set({ byName });
    // The picture still shows until the page closes if the browser is out of room.
    try { localStorage.setItem(KEY, JSON.stringify(byName)); return true; } catch { return false; }
  },
}));

/** Cut a picture to a square around the upper middle, where the face usually is, and make it small. */
export async function shrinkPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That is not a picture.');
  const img = await createImageBitmap(file).catch(() => { throw new Error('This browser could not read that picture. Try a JPG or PNG.'); });
  const side = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) * 0.2, side, side, 0, 0, SIZE, SIZE);
  img.close();
  return c.toDataURL('image/jpeg', 0.85);
}
