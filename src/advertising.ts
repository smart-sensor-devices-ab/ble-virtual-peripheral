import { normalizeHex, validUuid } from './model';
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
function ad(type: number, data: Uint8Array): string {
  return (
    (data.length + 1).toString(16).padStart(2, '0').toUpperCase() +
    type.toString(16).padStart(2, '0').toUpperCase() +
    hex(data)
  );
}
export function serviceBytes(uuid: string): Uint8Array {
  if (!validUuid(uuid)) throw Error('Enter a valid service UUID.');
  const compact = uuid.replace(/-/g, '');
  return new Uint8Array(
    (compact.match(/../g) || []).map((x) => parseInt(x, 16)).reverse(),
  );
}
export function automaticAdvertising(
  name: string,
  uuid: string,
  include: boolean,
): { adv: string; scan: string; note: string } {
  const title = new TextEncoder().encode(name);
  if (!title.length) throw Error('Enter a device name.');
  if (title.length > 26)
    throw Error(
      'Device name must be 26 UTF-8 bytes or fewer to fit the scan response.',
    );
  const uuidData = include ? serviceBytes(uuid) : new Uint8Array();
  const service = include
    ? ad(uuidData.length === 2 ? 0x03 : 0x07, uuidData)
    : '';
  const named = ad(0x09, title);
  if (service.length / 2 + named.length / 2 <= 28)
    return {
      adv: service + named,
      scan: named,
      note: 'Name and service UUID are in advertising data.',
    };
  return { adv: service, scan: named, note: 'Name is in the scan response.' };
}
export function validatePacket(value: string, limit: number): string {
  const h = normalizeHex(value);
  if (h.length / 2 > limit) throw Error(`Payload exceeds ${limit} bytes.`);
  for (let i = 0; i < h.length / 2; ) {
    const length = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    if (!length || i + 1 + length > h.length / 2)
      throw Error('Invalid BLE AD structure length.');
    i += 1 + length;
  }
  return h;
}
export function commandPacket(value: string): string {
  const h = normalizeHex(value);
  const structures: string[] = [];
  for (let i = 0; i < h.length / 2; ) {
    const length = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    if (!length || i + 1 + length > h.length / 2)
      throw Error('Invalid BLE AD structure length.');
    structures.push(
      (h.slice(i * 2, (i + 1 + length) * 2).match(/../g) || []).join(':'),
    );
    i += 1 + length;
  }
  return structures.join(' ');
}
