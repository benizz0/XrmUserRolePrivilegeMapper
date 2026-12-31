import { expect, it } from 'vitest';
import { zip } from '../src/core/zip';

/** Lit l'archive par son répertoire final, comme un outil d'extraction. */
function unzip(archive: Uint8Array) {
  const view = new DataView(archive.buffer);
  const text = (at: number, length: number) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(archive.subarray(at, at + length));
  const end = archive.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  let at = view.getUint32(end + 16, true);
  expect(at + view.getUint32(end + 12, true)).toBe(end);
  return Array.from({ length: view.getUint16(end + 10, true) }, () => {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const [crc, size, nameLength, local] = [view.getUint32(at + 16, true), view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint32(at + 42, true)];
    const name = text(at + 46, nameLength);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(text(local + 30, nameLength)).toBe(name);
    // Les deux descriptions d'un fichier doivent dire la même chose.
    expect(archive.subarray(local + 4, local + 30)).toEqual(archive.subarray(at + 6, at + 32));
    const content = archive.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    const [time, day] = [view.getUint16(at + 12, true), view.getUint16(at + 14, true)];
    at += 46 + nameLength;
    return { name, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(content), crc, time, day };
  });
}

it("une archive rend chaque fichier, son chemin et ses accents, sans BOM", () => {
  const files = new Map([
    ['Access.pbip', '{}\n'],
    ['Access.Report/définition/vide.json', ''],
    ['Access.SemanticModel/model.tmdl', "table 'Équipes'\n"],
  ]);
  const entries = unzip(zip(files, new Date(2026, 11, 31, 10, 20, 30)));
  expect(new Map(entries.map((e) => [e.name, e.text]))).toEqual(files);
  expect(entries[0]!.time).toBe((10 << 11) | (20 << 5) | 15);
  expect(entries[0]!.day).toBe((46 << 9) | (12 << 5) | 31);
});

it('la somme de contrôle est celle de CRC-32, sinon un extracteur refuse le fichier', () => {
  // Valeur de contrôle publiée avec l'algorithme.
  const [entry] = unzip(zip(new Map([['a.txt', '123456789']]), new Date()));
  expect(entry!.crc).toBe(0xcbf43926);
});
