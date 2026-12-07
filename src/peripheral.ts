import type { Config } from './model';
import { encodeValue, expandBluetoothUuid, validUuid } from './model';
import { automaticAdvertising, commandPacket, validatePacket } from './advertising';
import { BleuSerial } from './serial';

export function validateConfig(c: Config) {
  if (!c.deviceName.trim() || /[\r\n=]/.test(c.deviceName)) throw Error('Enter a device name without line breaks or =.');
  if (!validUuid(c.serviceUuid)) throw Error('Enter a valid service UUID.');
  if (c.characteristics.length < 1 || c.characteristics.length > 5) throw Error('Add between 1 and 5 characteristics.');
  const uuids = new Set([expandBluetoothUuid(c.serviceUuid)]);
  for (const x of c.characteristics) {
    if (!validUuid(x.uuid)) throw Error(`${x.name}: invalid UUID.`);
    if (uuids.has(expandBluetoothUuid(x.uuid))) throw Error(`${x.name}: UUID must be unique.`);
    uuids.add(expandBluetoothUuid(x.uuid));
    if (!x.read && !x.write && !x.writeNoResponse && !x.notify) throw Error(`${x.name}: select at least one property.`);
    const length = encodeValue(x.format, x.value).length / 2;
    if (length < 1 || length > 250) throw Error(`${x.name}: value must be 1–250 bytes.`);
  }
  const auto = automaticAdvertising(c.deviceName, c.serviceUuid, c.includeService);
  const adv = validatePacket(c.mode === 'automatic' ? auto.adv : c.customAdv, 28);
  const scan = validatePacket(c.mode === 'automatic' ? auto.scan : c.customScan, 31);
  if (!adv) throw Error('Advertising data cannot be empty.');
  return { adv, scan };
}

export type GapStatus = { role: string; connected: boolean; advertising: boolean };
export function parseGapStatus(lines: string[]): GapStatus {
  const status: Partial<GapStatus> = {};
  for (const line of lines) {
    try {
      const data = JSON.parse(line) as Record<string, unknown>;
      if (typeof data.gap_role === 'string') status.role = data.gap_role.toLowerCase();
      if (typeof data.connected === 'boolean') status.connected = data.connected;
      if (typeof data.advertising === 'boolean') status.advertising = data.advertising;
    } catch {
      if (/peripheral role/i.test(line)) status.role = 'peripheral';
      else if (/central role/i.test(line)) status.role = 'central';
      else if (/dual role/i.test(line)) status.role = 'dual';
      if (/^not connected$/i.test(line)) status.connected = false;
      else if (/^connected$/i.test(line)) status.connected = true;
      if (/^not advertising$/i.test(line)) status.advertising = false;
      else if (/^advertising$/i.test(line)) status.advertising = true;
    }
  }
  if (status.role === undefined || status.connected === undefined || status.advertising === undefined) {
    throw Error('Could not read the dongle role, connection, and advertising state.');
  }
  return status as GapStatus;
}

async function gapStatus(serial: BleuSerial): Promise<GapStatus> {
  return parseGapStatus(await serial.command('AT+GAPSTATUS'));
}

async function setUuid(serial: BleuSerial, index: number, uuid: string) {
  const command = (value: string) => `AT+CUSTOMSERVICE=${index}=UUID=${value}`;
  try {
    await serial.command(command(uuid));
  } catch (error) {
    if (!/^[0-9a-f]{4}$/i.test(uuid) || !/invalid parameter/i.test(String(error))) throw error;
    await serial.command(command(expandBluetoothUuid(uuid)));
  }
}

export async function startPeripheral(serial: BleuSerial, c: Config, log: (message: string) => void) {
  const { adv, scan } = validateConfig(c);
  const state = await gapStatus(serial);
  if (state.advertising) await serial.commandAndWaitForEvent('AT+ADVSTOP', /advertising stopped/i);
  if (state.connected) await serial.commandAndWaitForEvent('AT+GAPDISCONNECTALL', /"action":"disconnected"|^disconnected/i);
  await serial.command('AT+CUSTOMSERVICERESET');
  if (state.role !== 'peripheral') await serial.command('AT+PERIPHERAL');
  await serial.command(`AT+DEVICENAME=${c.deviceName}`);
  await setUuid(serial, 0, c.serviceUuid);
  for (const [i, x] of c.characteristics.entries()) {
    const prefix = `AT+CUSTOMSERVICE=${i + 1}=`;
    await setUuid(serial, i + 1, x.uuid);
    await serial.command(`${prefix}PROP=${(x.read ? 'R' : '') + (x.write ? 'W' : '') + (x.writeNoResponse ? 'X' : '') + (x.notify ? 'N' : '')}`);
    if (x.read || x.write || x.writeNoResponse) await serial.command(`${prefix}PERM=${(x.read ? 'R' : '') + (x.write || x.writeNoResponse ? 'W' : '')}`);
    await serial.command(`${prefix}LEN=250`);
    await serial.command(`${prefix}VALUEB=${encodeValue(x.format, x.value)}`);
    log(`${x.name} configured`);
  }
  await serial.command(`AT+ADVDATA=${commandPacket(adv)}`);
  if (scan) await serial.command(`AT+ADVRESP=${commandPacket(scan)}`);
  await serial.command('AT+CUSTOMSERVICESTART');
  const units = Math.round(c.interval / 0.625);
  await serial.command(`AT+ADVSTART=1;${units};${units};0;`);
  log('Connectable advertising started');
}

export async function stopPeripheral(serial: BleuSerial) {
  const state = await gapStatus(serial);
  if (state.advertising) await serial.commandAndWaitForEvent('AT+ADVSTOP', /advertising stopped/i);
  if (state.connected) await serial.commandAndWaitForEvent('AT+GAPDISCONNECTALL', /"action":"disconnected"|^disconnected/i);
  try {
    await serial.command('AT+CUSTOMSERVICESTOP');
  } catch (error) {
    if (!/already done/i.test(String(error))) throw error;
  }
}

export async function updateValue(serial: BleuSerial, index: number, format: Config['characteristics'][number]['format'], value: string) {
  const hex = encodeValue(format, value);
  if (!hex || hex.length / 2 > 250) throw Error('Value must be 1–250 bytes.');
  await serial.command(`AT+CUSTOMSERVICE=${index + 1}=VALUEB=${hex}`);
}
