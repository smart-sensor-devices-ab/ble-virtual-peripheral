import {describe,it,expect} from 'vitest';
import {BleuSerial,type SerialPortLike} from './serial';

describe('BleuSerial',()=>{it('handles split replies, events and command errors',async()=>{
  let input!:ReadableStreamDefaultController<Uint8Array>;const commands:string[]=[];const encoder=new TextEncoder();
  const readable=new ReadableStream<Uint8Array>({start(controller){input=controller;}});
  const writable=new WritableStream<Uint8Array>({write(bytes){const command=new TextDecoder().decode(bytes).trim();commands.push(command);const reply=command==='AT'?'AT\r\nOK\r\n':command==='ATV1'?'ATV1\r\nVERBOSE ON\r\n':command==='AT+GAPSTATUS'?'{"C":1,"cmd":"AT+GAPSTATUS"}\r\n{"A":1,"err":0}\r\n{"R":1,"gap_role":"peripheral"}\r\n{"R":1,"connected":false,"advertising":false}\r\n{"E":1,"nol":5}\r\n':command==='AT+BAD'?'{"A":2,"err":1,"errMsg":"unsupported"}\r\n':'{"A":3,"err":0}\r\n{"E":3,"nol":3}\r\n';queueMicrotask(()=>{const midpoint=Math.floor(reply.length/2);input.enqueue(encoder.encode(reply.slice(0,midpoint)));input.enqueue(encoder.encode(reply.slice(midpoint)));if(command==='AT+ADVSTOP')setTimeout(()=>input.enqueue(encoder.encode('{260:"FFFF","evt":{"action":"advertising stopped"}}\r\n')),10);});}});
  const port:SerialPortLike={readable,writable,open:async()=>{},close:async()=>{},getInfo:()=>({usbVendorId:123})};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serial:{requestPort:async()=>port}}});
  const events:string[]=[];const serial=new BleuSerial(e=>events.push(`${e.kind}:${e.line}`));
  const info=await serial.connect();expect(info.join(' ')).toContain('peripheral');
  input.enqueue(encoder.encode('{281:"0000","evt":{"action":"central connected"}}\r\n'));
  await serial.command('AT+GOOD');expect(commands).toEqual(['AT','ATV1','AT+GAPSTATUS','AT+GOOD']);
  expect(events.some(x=>x.includes('central connected'))).toBe(true);
  await serial.commandAndWaitForEvent('AT+ADVSTOP',/advertising stopped/i);
  expect(events.some(x=>x.includes('advertising stopped'))).toBe(true);
  await expect(serial.command('AT+BAD')).rejects.toThrow('unsupported');
  await serial.disconnect();
});});
