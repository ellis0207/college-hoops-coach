/** Minimal pipe-separated parser for data/real files. First line is the header. */
export function parsePsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '' && !l.startsWith('#'));
  if (lines.length === 0) return [];
  const header = lines[0].split('|').map((h) => h.trim());
  return lines.slice(1).map((line, i) => {
    const cells = line.split('|');
    if (cells.length !== header.length) {
      throw new Error(`Data row ${i + 2} has ${cells.length} fields, expected ${header.length}: ${line}`);
    }
    const row: Record<string, string> = {};
    header.forEach((h, j) => (row[h] = cells[j].trim()));
    return row;
  });
}
