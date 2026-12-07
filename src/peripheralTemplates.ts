import { automaticAdvertising } from './advertising';
import { DEFAULT_CONFIG, type Characteristic, type Config, type Format } from './model';

export type TemplateId = 'custom' | 'heartRate' | 'temperature' | 'tempHumidity' | 'battery' | 'environment' | 'light' | 'uart';
type CharacteristicPreset = Pick<Characteristic, 'name' | 'uuid' | 'read' | 'write' | 'writeNoResponse' | 'notify' | 'format' | 'value'> & { description?: string };
type TemplateDefinition = { id: TemplateId; label: string; deviceName?: string; serviceName?: string; serviceUuid?: string; characteristics?: CharacteristicPreset[] };

function characteristic(name: string, uuid: string, properties: string, format: Format, value: string, description?: string): CharacteristicPreset {
  return { name, uuid, read: properties.includes('R'), write: properties.includes('W'), writeNoResponse: properties.includes('X'), notify: properties.includes('N'), format, value, description };
}

export const peripheralTemplates: TemplateDefinition[] = [
  { id: 'custom', label: 'Custom Peripheral' },
  { id: 'heartRate', label: 'Heart Rate Monitor', deviceName: 'VirtualHeartRate', serviceName: 'Heart Rate Service', serviceUuid: '180D', characteristics: [
    characteristic('Heart Rate Measurement', '2A37', 'N', 'HEX', '0048', 'Flags byte 00 and heart rate 48 (hex) represent 72 BPM.'),
    characteristic('Body Sensor Location', '2A38', 'R', 'Uint8', '1', '1 represents chest.')
  ] },
  { id: 'temperature', label: 'Temperature Sensor', deviceName: 'VirtualTemperature', serviceName: 'Environmental Sensing', serviceUuid: '181A', characteristics: [
    characteristic('Temperature', '2A6E', 'RN', 'Int16', '2350', 'Temperature in hundredths of °C; 2350 represents 23.50 °C.')
  ] },
  { id: 'tempHumidity', label: 'Temperature & Humidity Sensor', deviceName: 'VirtualTempHumidity', serviceName: 'Environmental Sensing', serviceUuid: '181A', characteristics: [
    characteristic('Temperature', '2A6E', 'RN', 'Int16', '2350', 'Temperature in hundredths of °C; 2350 represents 23.50 °C.'),
    characteristic('Humidity', '2A6F', 'RN', 'Uint16', '4500', 'Humidity in hundredths of %RH; 4500 represents 45.00%.')
  ] },
  { id: 'battery', label: 'Battery Monitor', deviceName: 'VirtualBattery', serviceName: 'Battery Service', serviceUuid: '180F', characteristics: [
    characteristic('Battery Level', '2A19', 'RN', 'Uint8', '85', 'Battery level in percent; 85 represents 85%.')
  ] },
  { id: 'environment', label: 'Environmental Sensor', deviceName: 'VirtualEnvironment', serviceName: 'Environmental Sensing', serviceUuid: '181A', characteristics: [
    characteristic('Temperature', '2A6E', 'RN', 'Int16', '2350', 'Temperature in hundredths of °C; 2350 represents 23.50 °C.'),
    characteristic('Humidity', '2A6F', 'RN', 'Uint16', '4500', 'Humidity in hundredths of %RH; 4500 represents 45.00%.'),
    characteristic('Pressure', '2A6D', 'RN', 'Uint32', '1013250', 'Pressure in 0.1 Pa; 1013250 represents 1013.25 hPa.')
  ] },
  { id: 'light', label: 'Smart Light', deviceName: 'VirtualLight', serviceName: 'Light Control', serviceUuid: 'a0000000-0000-4000-8000-000000000001', characteristics: [
    characteristic('Power', 'a0000000-0000-4000-8000-000000000002', 'RWN', 'Uint8', '1', '0 = Off, 1 = On.'),
    characteristic('Brightness', 'a0000000-0000-4000-8000-000000000003', 'RWN', 'Uint8', '75', 'Brightness from 0 to 100%.')
  ] },
  { id: 'uart', label: 'UART Device', deviceName: 'VirtualUART', serviceName: 'Nordic UART Service', serviceUuid: '6E400001-B5A3-F393-E0A9-E50E24DCCA9E', characteristics: [
    characteristic('RX', '6E400002-B5A3-F393-E0A9-E50E24DCCA9E', 'WX', 'Text', 'Ready', 'Central devices write here, with or without a response.'),
    characteristic('TX', '6E400003-B5A3-F393-E0A9-E50E24DCCA9E', 'N', 'Text', 'Hello World', 'Updates notify subscribed central devices.')
  ] }
];

export function makeTemplateConfig(id: TemplateId): Config {
  const definition = peripheralTemplates.find(x => x.id === id);
  if (!definition) throw Error(`Unknown peripheral template: ${id}`);
  const base = structuredClone(DEFAULT_CONFIG);
  if (id === 'custom') return base;
  const deviceName = definition.deviceName!;
  const serviceUuid = definition.serviceUuid!;
  const advertising = automaticAdvertising(deviceName, serviceUuid, true);
  return {
    ...base, templateId: id, deviceName, serviceName: definition.serviceName!, serviceUuid,
    interval: 100, mode: 'automatic', includeService: true,
    customAdv: advertising.adv, customScan: advertising.scan,
    characteristics: definition.characteristics!.map((preset, index) => ({ ...preset, id: `${id}-${index + 1}`, current: preset.value }))
  };
}
