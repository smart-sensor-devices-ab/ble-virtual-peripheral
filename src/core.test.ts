import {describe,it,expect} from 'vitest';
import {automaticAdvertising,commandPacket,validatePacket} from './advertising';
import {DEFAULT_CONFIG,encodeValue,expandBluetoothUuid,validUuid} from './model';
import {parseGapStatus,startPeripheral,stopPeripheral,validateConfig} from './peripheral';
import type {BleuSerial} from './serial';
import {makeTemplateConfig,peripheralTemplates} from './peripheralTemplates';
describe('BLE data helpers',()=>{it('loads valid automatic and custom defaults',()=>{expect(validateConfig(DEFAULT_CONFIG).adv).toBeTruthy();expect(validateConfig({...DEFAULT_CONFIG,mode:'custom'}).scan).toBeTruthy();});it('generates service advertising and scan name within legacy limits',()=>{const p=automaticAdvertising('MyVirtualDevice','12345678-1234-5678-1234-000000000001',true);expect(p.adv.length/2).toBe(18);expect(p.scan.length/2).toBe(17);expect(validatePacket(p.adv,28)).toBe(p.adv);expect(validatePacket(p.scan,31)).toBe(p.scan);});it('rejects malformed AD structures and oversized payloads',()=>{expect(()=>validatePacket('050941',28)).toThrow();expect(()=>validatePacket('AA'.repeat(29),28)).toThrow();});it('validates UUIDs',()=>{expect(validUuid('180F')).toBe(true);expect(validUuid('12345678-1234-5678-1234-000000000001')).toBe(true);expect(validUuid('bad')).toBe(false);});it('encodes numeric values little endian',()=>{expect(encodeValue('Uint16','4660')).toBe('3412');expect(encodeValue('Int16','-2')).toBe('FEFF');expect(encodeValue('Float32','1.5')).toBe('0000C03F');expect(encodeValue('Text','Hi')).toBe('4869');expect(()=>encodeValue('Uint8','256')).toThrow();});});
describe('advertising command format',()=>{it('uses colon-separated bytes and spaces between AD structures',()=>{expect(commandPacket('03030F1803094142')).toBe('03:03:0F:18 03:09:41:42');expect(commandPacket('03:03:0F:18 03:09:41:42')).toBe('03:03:0F:18 03:09:41:42');});it('sends documented command syntax during start',async()=>{const commands:string[]=[];const serial={command:async(command:string)=>{commands.push(command);return command==='AT+GAPSTATUS'?['{"R":1,"gap_role":"peripheral"}','{"R":1,"connected":false,"advertising":false}']:[];}} as unknown as BleuSerial;await startPeripheral(serial,DEFAULT_CONFIG,()=>{});expect(commands).toContain('AT+ADVDATA=11:07:01:00:00:00:00:00:34:12:78:56:34:12:78:56:34:12');expect(commands).toContain('AT+ADVRESP=10:09:4D:79:56:69:72:74:75:61:6C:44:65:76:69:63:65');expect(commands).not.toContain('AT+PERIPHERAL');expect(commands).not.toContain('AT+ADVSTOP');expect(commands).not.toContain('AT+GAPDISCONNECTALL');});});

describe('dongle state handling',()=>{it('parses the reported peripheral state',()=>{expect(parseGapStatus(['{"R":28,"gap_role":"peripheral","ble_drop":0}','{"R":28,"connected":false,"advertising":false}'])).toEqual({role:'peripheral',connected:false,advertising:false});});it('stops only active operations and accepts service already stopped',async()=>{const commands:string[]=[];const serial={command:async(command:string)=>{commands.push(command);if(command==='AT+GAPSTATUS')return ['{"R":1,"gap_role":"peripheral"}','{"R":1,"connected":false,"advertising":false}'];if(command==='AT+CUSTOMSERVICESTOP')throw Error('AT+CUSTOMSERVICESTOP: already done');return [];}} as unknown as BleuSerial;await stopPeripheral(serial);expect(commands).toEqual(['AT+GAPSTATUS','AT+CUSTOMSERVICESTOP']);});});

describe('asynchronous advertising stop',()=>{it('waits for the stop event before resetting service settings',async()=>{
  const commands:string[]=[];
  const serial={command:async(command:string)=>{commands.push(command);return command==='AT+GAPSTATUS'?['{"R":1,"gap_role":"peripheral"}','{"R":1,"connected":false,"advertising":true}']:[];},commandAndWaitForEvent:async(command:string)=>{commands.push(command);commands.push('advertising stopped event');}} as unknown as BleuSerial;
  await startPeripheral(serial,DEFAULT_CONFIG,()=>{});
  expect(commands.slice(0,4)).toEqual(['AT+GAPSTATUS','AT+ADVSTOP','advertising stopped event','AT+CUSTOMSERVICERESET']);
});});

describe('peripheral templates',()=>{
  it('creates valid configurations for every preset',()=>{
    for(const template of peripheralTemplates){const config=makeTemplateConfig(template.id);const packets=validateConfig(config);expect(config.mode).toBe('automatic');expect(config.interval).toBe(100);expect(config.characteristics.length).toBeGreaterThan(0);expect(packets.adv.length/2).toBeLessThanOrEqual(28);expect(packets.scan.length/2).toBeLessThanOrEqual(31);}
  });
  it('expands standard UUIDs and advertises a 16-bit service',()=>{
    expect(expandBluetoothUuid('180D')).toBe('0000180D-0000-1000-8000-00805F9B34FB');
    expect(validateConfig(makeTemplateConfig('heartRate')).adv.startsWith('03030D18')).toBe(true);
  });
  it('uses the documented write-without-response property for UART RX',async()=>{
    const commands:string[]=[];
    const serial={command:async(command:string)=>{commands.push(command);return command==='AT+GAPSTATUS'?['{"R":1,"gap_role":"peripheral"}','{"R":1,"connected":false,"advertising":false}']:[];}} as unknown as BleuSerial;
    await startPeripheral(serial,makeTemplateConfig('uart'),()=>{});
    expect(commands).toContain('AT+CUSTOMSERVICE=1=PROP=WX');
    expect(commands).toContain('AT+CUSTOMSERVICE=1=PERM=W');
  });
  it('retries a rejected 16-bit UUID using the Bluetooth Base UUID',async()=>{
    const commands:string[]=[];
    const serial={command:async(command:string)=>{
      commands.push(command);
      if(command==='AT+GAPSTATUS')return ['{"R":1,"gap_role":"peripheral"}','{"R":1,"connected":false,"advertising":false}'];
      if(command==='AT+CUSTOMSERVICE=0=UUID=180F')throw Error('AT+CUSTOMSERVICE=0=UUID=180F: invalid parameter');
      return [];
    }} as unknown as BleuSerial;
    await startPeripheral(serial,makeTemplateConfig('battery'),()=>{});
    expect(commands).toContain('AT+CUSTOMSERVICE=0=UUID=0000180F-0000-1000-8000-00805F9B34FB');
  });
});
