interface Saver { save: (r: { filename: string; data: Blob }) => Promise<{ status: string }> }
type Host = { use?: (name: string) => Promise<Saver | null> };

const host = (): Host | undefined => (window as unknown as { claude?: Host }).claude;
/** True when the game runs inside its claude.ai page, where links cannot download and only some file types are allowed. */
export const hosted = (): boolean => typeof host()?.use === 'function';

/** Hand the player a file. Returns what to tell them. */
export async function saveFile(filename: string, data: Blob): Promise<{ ok: boolean; text: string }> {
  if (hosted()) {
    const d = await host()!.use!('downloads').catch(() => null);
    if (!d) return { ok: false, text: 'Files cannot be saved from here. Open the game in a browser and try again.' };
    try {
      await d.save({ filename, data });
      return { ok: true, text: `Saved ${filename}.` };
    } catch (e) {
      const code = (e as { code?: string })?.code;
      return { ok: false, text: code === 'declined' ? 'Nothing was saved.' : code === 'rate_limited' ? 'One file at a time. Wait a moment and try again.' : 'The file could not be saved here. Open the game in a browser and try again.' };
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return { ok: true, text: `Downloaded ${filename}.` };
}
