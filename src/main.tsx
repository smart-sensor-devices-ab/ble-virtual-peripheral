import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Bluetooth,
  Usb,
  Radio,
  Plus,
  Trash2,
  RefreshCw,
  Copy,
  Play,
  Square,
  Layers,
} from 'lucide-react';
import {
  DEFAULT_CONFIG,
  FORMATS,
  defaultFor,
  encodeValue,
  newCharacteristic,
  type Characteristic,
  type Config,
} from './model';
import { automaticAdvertising, validatePacket } from './advertising';
import { BleuSerial, type SerialEvent } from './serial';
import {
  startPeripheral,
  stopPeripheral,
  updateValue,
  validateConfig,
} from './peripheral';
import {
  makeTemplateConfig,
  peripheralTemplates,
  type TemplateId,
} from './peripheralTemplates';
import './style.css';
type Entry = {
  id: number;
  time: string;
  kind: 'info' | 'success' | 'error' | 'incoming' | 'outgoing' | 'raw';
  message: string;
};
function saved(): Config {
  try {
    const c = JSON.parse(localStorage.getItem('bleuio-config-v1') || 'null');
    if (c && Array.isArray(c.characteristics))
      return {
        ...DEFAULT_CONFIG,
        ...c,
        templateId: peripheralTemplates.some((t) => t.id === c.templateId)
          ? c.templateId
          : 'custom',
        characteristics: c.characteristics.map((x: Characteristic) => ({
          ...x,
          writeNoResponse: x.writeNoResponse ?? false,
          current: x.value,
        })),
      };
  } catch {}
  return structuredClone(DEFAULT_CONFIG);
}
function App() {
  const [config, setConfig] = useState<Config>(saved);
  const [status, setStatus] = useState('Disconnected');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<Entry[]>([]);
  const [raw, setRaw] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [busy, setBusy] = useState(false);
  const serial = useRef<BleuSerial | null>(null);
  const logBox = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const active = ['Advertising', 'Central connected'].includes(status);
  const locked = busy || active;
  const log = (message: string, kind: Entry['kind'] = 'info') =>
    setLogs((prev) =>
      [
        ...prev,
        {
          id: ++seq.current,
          time: new Date().toLocaleTimeString(),
          kind,
          message,
        },
      ].slice(-300),
    );
  const onSerial = (event: SerialEvent) => {
    if (event.kind === 'raw') {
      log(event.line, 'raw');
      return;
    }
    if (event.kind === 'disconnect') {
      setStatus('Disconnected');
      setBusy(false);
      log(event.line, 'error');
      return;
    }
    let message = event.line;
    try {
      const data = JSON.parse(message);
      const evt = data.evt;
      if (evt?.handleName && evt?.hex) {
        const match = String(evt.handleName).match(/cust_char(\d+)/);
        if (match) {
          const n = Number(match[1]) - 1;
          const hex = String(evt.hex).replace(/^0x/i, '');
          setConfig((c) => ({
            ...c,
            characteristics: c.characteristics.map((x, i) =>
              i === n
                ? {
                    ...x,
                    current:
                      x.format === 'Text'
                        ? evt.ascii ||
                          new TextDecoder().decode(
                            new Uint8Array(
                              (hex.match(/../g) || []).map((b: string) =>
                                parseInt(b, 16),
                              ),
                            ),
                          )
                        : hex,
                  }
                : x,
            ),
          }));
          message = `Incoming write to characteristic ${n + 1}: ${evt.ascii || evt.hex}`;
        }
      } else if (evt?.action) message = String(evt.action);
      else if (data.action) message = String(data.action);
    } catch {}
    if (/disconnect/i.test(message)) {
      setStatus((s) => (s === 'Central connected' ? 'Advertising' : s));
      log(message, 'info');
    } else if (/connected/i.test(message)) {
      setStatus('Central connected');
      log(message, 'success');
    } else
      log(message, /RX:|Incoming write/i.test(message) ? 'incoming' : 'info');
  };
  useEffect(() => {
    localStorage.setItem('bleuio-config-v1', JSON.stringify(config));
  }, [config]);
  useEffect(() => {
    if (autoScroll && logBox.current)
      logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [logs, autoScroll]);
  useEffect(
    () => () => {
      void serial.current?.disconnect();
    },
    [],
  );
  const auto = useMemo(() => {
    try {
      return automaticAdvertising(
        config.deviceName,
        config.serviceUuid,
        config.includeService,
      );
    } catch {
      return null;
    }
  }, [config.deviceName, config.serviceUuid, config.includeService]);
  const packetInfo = (value: string, limit: number) => {
    try {
      return `${validatePacket(value, limit).length / 2} / ${limit} bytes`;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const edit = (patch: Partial<Config>) =>
    setConfig((c) => ({ ...c, ...patch }));
  const editChar = (id: string, patch: Partial<Characteristic>) =>
    setConfig((c) => ({
      ...c,
      characteristics: c.characteristics.map((x) =>
        x.id === id ? { ...x, ...patch } : x,
      ),
    }));
  const switchTemplate = (id: TemplateId) => {
    if (id === config.templateId) return;
    const baseline = makeTemplateConfig(config.templateId as TemplateId);
    const withoutCurrent = (c: Config) => ({
      ...c,
      characteristics: c.characteristics.map((x) => ({
        ...x,
        current: x.value,
      })),
    });
    if (
      JSON.stringify(withoutCurrent(config)) !== JSON.stringify(baseline) &&
      !window.confirm(
        'Switching templates will replace your modified configuration. Continue?',
      )
    )
      return;
    setConfig(makeTemplateConfig(id));
    setError('');
  };
  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const s = new BleuSerial(onSerial);
      serial.current = s;
      await s.connect();
      setStatus('Ready');
      log('USB connection verified', 'success');
    } catch (e) {
      setStatus('Disconnected');
      setError((e as Error).message);
      log((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    await serial.current?.disconnect();
    serial.current = null;
    setStatus('Disconnected');
    log('USB disconnected');
    setBusy(false);
  };
  const start = async () => {
    setError('');
    try {
      validateConfig(config);
      if (!serial.current?.connected)
        throw Error('Connect a BleuIO dongle first.');
      setBusy(true);
      setStatus('Starting');
      log('Peripheral configuration started');
      await startPeripheral(serial.current, config, (m) => log(m, 'success'));
      setConfig((c) => ({
        ...c,
        characteristics: c.characteristics.map((x) => ({
          ...x,
          current: x.value,
        })),
      }));
      setStatus('Advertising');
      log('Peripheral started', 'success');
    } catch (e) {
      setStatus('Error');
      setError((e as Error).message);
      log((e as Error).message, 'error');
      try {
        if (serial.current?.connected) await stopPeripheral(serial.current);
      } catch {}
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    if (!serial.current) return;
    setBusy(true);
    setStatus('Stopping');
    try {
      await stopPeripheral(serial.current);
      setStatus('Stopped');
      log('Peripheral stopped', 'success');
    } catch (e) {
      setStatus('Error');
      setError((e as Error).message);
      log((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const update = async (x: Characteristic, i: number) => {
    if (!serial.current) return;
    setError('');
    try {
      await updateValue(serial.current, i, x.format, x.value);
      editChar(x.id, { current: x.value });
      log(`${x.name} value updated`, 'outgoing');
    } catch (e) {
      setError((e as Error).message);
      log((e as Error).message, 'error');
    }
  };
  const connected = status !== 'Disconnected';
  return (
    <main className="shell">
      <header className="hero">
        <div className="brand">
          <img
            className="brandLogo"
            src={`${import.meta.env.BASE_URL}bleuio-logo.png`}
            alt="BleuIO"
          />
          <div>
            <h1>Virtual Peripheral</h1>
            <p>Create and test BLE peripherals using BleuIO.</p>
          </div>
        </div>

        <div className="heroStatus">
          <span className={'dot ' + (active ? 'on' : '')} />
          {status}
        </div>
      </header>
      <section className="section">
        <div className="sectionHead">
          <div className="sectionIcon">
            <Usb size={19} />
          </div>
          <div>
            <h2>USB Connection</h2>
            <p>
              Connect your BleuIO dongle to configure and run the peripheral.
            </p>
          </div>
        </div>
        <div className="connection">
          <div>
            <strong>
              {connected ? 'BleuIO dongle' : 'No dongle connected'}
            </strong>
            <small>
              {connected ? `Connected` : 'Connect a USB dongle to get started'}
            </small>
          </div>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || connected || !('serial' in navigator)}
              onClick={connect}
            >
              <Usb size={16} /> Connect BleuIO
            </button>
            <button disabled={busy || !connected} onClick={disconnect}>
              Disconnect
            </button>
          </div>
        </div>
        {!('serial' in navigator) && (
          <p className="notice">
            Web Serial is unavailable. Open this page in Chrome or Edge on HTTPS
            or localhost.
          </p>
        )}
      </section>
      <section className="section templateSection">
        <div className="sectionHead">
          <div className="sectionIcon">
            <Layers size={19} />
          </div>
          <div>
            <h2>Peripheral Template</h2>
            <p>
              Choose a predefined BLE peripheral or create your own custom
              configuration.
            </p>
          </div>
        </div>
        <label className="templateSelect">
          Template
          <select
            disabled={locked}
            value={config.templateId}
            onChange={(e) => switchTemplate(e.target.value as TemplateId)}
          >
            {peripheralTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">
          Presets are development examples, not complete certified Bluetooth
          profiles. If a bonded phone shows an older service list after
          switching templates, remove its bond and rediscover the device.
        </p>
      </section>
      <section className="section">
        <div className="sectionHead">
          <div className="sectionIcon">
            <Radio size={19} />
          </div>
          <div>
            <h2>Advertising Configuration</h2>
            <p>Choose how your device appears to nearby BLE scanners.</p>
          </div>
        </div>
        <div className="grid two">
          <label>
            Device name
            <input
              disabled={locked}
              value={config.deviceName}
              onChange={(e) => edit({ deviceName: e.target.value })}
            />
            <small>Visible in advertising or scan response.</small>
          </label>
          <label>
            Advertising interval
            <select
              disabled={locked}
              value={config.interval}
              onChange={(e) => edit({ interval: Number(e.target.value) })}
            >
              {[20, 50, 100, 200, 500, 1000].map((n) => (
                <option key={n} value={n}>
                  {n} ms
                </option>
              ))}
            </select>
            <small>100 ms is a good starting point.</small>
          </label>
        </div>
        <div className="modeRow">
          <label>
            <input
              type="radio"
              disabled={locked}
              checked={config.mode === 'automatic'}
              onChange={() => edit({ mode: 'automatic' })}
            />{' '}
            Automatic advertising
          </label>
          <label>
            <input
              type="radio"
              disabled={locked}
              checked={config.mode === 'custom'}
              onChange={() => edit({ mode: 'custom' })}
            />{' '}
            Custom advertising
          </label>
        </div>
        {config.mode === 'automatic' ? (
          <div className="soft">
            <label className="check">
              <input
                type="checkbox"
                disabled={locked}
                checked={config.includeService}
                onChange={(e) => edit({ includeService: e.target.checked })}
              />{' '}
              Include service UUID in advertising
            </label>
            <p>{auto?.note || 'Enter a valid service UUID and device name.'}</p>
            <div className="payload">
              <span>
                Advertising <code>{auto?.adv || '—'}</code>
              </span>
              <span>
                Scan response <code>{auto?.scan || '—'}</code>
              </span>
            </div>
          </div>
        ) : (
          <div className="grid two">
            <label>
              Advertising data (HEX)
              <textarea
                disabled={locked}
                value={config.customAdv}
                onChange={(e) => edit({ customAdv: e.target.value })}
              />
              <small>
                {packetInfo(config.customAdv, 28)} · 3 flag bytes are added by
                BleuIO
              </small>
            </label>
            <label>
              Scan response (HEX)
              <textarea
                disabled={locked}
                value={config.customScan}
                onChange={(e) => edit({ customScan: e.target.value })}
              />
              <small>{packetInfo(config.customScan, 31)}</small>
            </label>
          </div>
        )}
      </section>
      <section className="section">
        <div className="sectionHead spread">
          <div className="sectionTitle">
            <div className="sectionIcon">
              <Bluetooth size={19} />
            </div>
            <div>
              <h2>Service &amp; Characteristics</h2>
              <p>Define one GATT service and up to five values.</p>
            </div>
          </div>
          <button
            disabled={locked}
            onClick={() => {
              setConfig(structuredClone(DEFAULT_CONFIG));
              setError('');
            }}
          >
            Reset defaults
          </button>
        </div>
        <div className="grid two">
          <label>
            Service name
            <input
              disabled={locked}
              value={config.serviceName}
              onChange={(e) => edit({ serviceName: e.target.value })}
            />
            <small>Local label for this interface.</small>
          </label>
          <label>
            Service UUID
            <div className="inputAction">
              <input
                disabled={locked}
                value={config.serviceUuid}
                onChange={(e) => edit({ serviceUuid: e.target.value })}
              />
              <button
                disabled={locked}
                title="Generate UUID"
                onClick={() => edit({ serviceUuid: crypto.randomUUID() })}
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </label>
        </div>
        <div className="subhead">
          <h3>
            Characteristics <span>{config.characteristics.length} / 5</span>
          </h3>
          <button
            disabled={locked || config.characteristics.length >= 5}
            onClick={() =>
              setConfig((c) => ({
                ...c,
                characteristics: [
                  ...c.characteristics,
                  newCharacteristic(c.characteristics.length + 1),
                ],
              }))
            }
          >
            <Plus size={16} /> Add characteristic
          </button>
        </div>
        <div className="charList">
          {config.characteristics.map((x, i) => (
            <div className="char" key={x.id}>
              <div className="charHead">
                <span className="charNumber">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <strong>{x.name || `Characteristic ${i + 1}`}</strong>
                <button
                  className="iconButton remove"
                  title="Remove characteristic"
                  disabled={locked}
                  onClick={() =>
                    setConfig((c) => ({
                      ...c,
                      characteristics: c.characteristics.filter(
                        (y) => y.id !== x.id,
                      ),
                    }))
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="grid two">
                <label>
                  Name
                  <input
                    disabled={locked}
                    value={x.name}
                    onChange={(e) => editChar(x.id, { name: e.target.value })}
                  />
                </label>
                <label>
                  UUID
                  <div className="inputAction">
                    <input
                      disabled={locked}
                      value={x.uuid}
                      onChange={(e) => editChar(x.id, { uuid: e.target.value })}
                    />
                    <button
                      disabled={locked}
                      title="Generate UUID"
                      onClick={() =>
                        editChar(x.id, { uuid: crypto.randomUUID() })
                      }
                    >
                      <RefreshCw size={16} />
                    </button>
                  </div>
                </label>
              </div>
              <div className="charOptions">
                <div>
                  <div className="fieldTitle">Properties</div>
                  <div className="checks">
                    {(
                      [
                        { key: 'read', label: 'Read' },
                        { key: 'write', label: 'Write' },
                        {
                          key: 'writeNoResponse',
                          label: 'Write without response',
                        },
                        { key: 'notify', label: 'Notify' },
                      ] as const
                    ).map((prop) => (
                      <label key={prop.key}>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={!!x[prop.key]}
                          onChange={(e) =>
                            editChar(x.id, { [prop.key]: e.target.checked })
                          }
                        />
                        {prop.label}
                      </label>
                    ))}
                  </div>
                </div>
                <label>
                  Data format
                  <select
                    disabled={locked}
                    value={x.format}
                    onChange={(e) => {
                      const f = e.target.value as Characteristic['format'];
                      let value = x.value;
                      try {
                        encodeValue(f, value);
                      } catch {
                        value = defaultFor(f);
                      }
                      editChar(x.id, { format: f, value });
                    }}
                  >
                    {FORMATS.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid valueGrid">
                <label>
                  {active ? 'Pending value' : 'Initial value'}
                  <input
                    value={x.value}
                    onChange={(e) => editChar(x.id, { value: e.target.value })}
                  />
                  {x.description && <small>{x.description}</small>}
                </label>
                <div className="current">
                  <span>Current value</span>
                  <strong>{active ? x.current : 'Set when started'}</strong>
                </div>
                <button disabled={!active || busy} onClick={() => update(x, i)}>
                  Update value
                </button>
              </div>
            </div>
          ))}
        </div>
        <p className="hint">
          Numeric values use little-endian bytes. Names are local labels; UUIDs
          and values are sent to the dongle.
        </p>
      </section>
      <section className="section control">
        <div className="sectionHead">
          <div className="sectionIcon">
            <Play size={19} />
          </div>
          <div>
            <h2>Peripheral Control</h2>
            <p>
              Start connectable advertising, then find this device with a BLE
              scanner.
            </p>
          </div>
        </div>
        <div className="controlRow">
          <div className="state">
            <span className={'dot ' + (active ? 'on' : '')} />
            <div>
              <strong>{status}</strong>
              <small>
                {active
                  ? `Advertising as ${config.deviceName}`
                  : connected
                    ? 'Dongle ready for configuration'
                    : 'Connect BleuIO to continue'}
              </small>
            </div>
          </div>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || !connected || active}
              onClick={start}
            >
              <Play size={16} /> Start Peripheral
            </button>
            <button disabled={busy || !active} onClick={stop}>
              <Square size={15} /> Stop Peripheral
            </button>
          </div>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="section logSection">
        <div className="sectionHead spread">
          <div className="sectionTitle">
            <div className="sectionIcon">
              <Radio size={19} />
            </div>
            <div>
              <h2>Communication Log</h2>
              <p>Recent device activity and operations.</p>
            </div>
          </div>
          <div className="actions">
            <button onClick={() => setLogs([])}>Clear log</button>
            <button
              onClick={() =>
                navigator.clipboard.writeText(
                  logs
                    .filter((x) => raw || x.kind !== 'raw')
                    .map((x) => `[${x.time}] ${x.message}`)
                    .join('\n'),
                )
              }
            >
              <Copy size={15} /> Copy log
            </button>
          </div>
        </div>
        <div className="logOptions">
          <label>
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />{' '}
            Auto-scroll
          </label>
          <label>
            <input
              type="checkbox"
              checked={raw}
              onChange={(e) => setRaw(e.target.checked)}
            />{' '}
            Show raw AT traffic
          </label>
        </div>
        <div className="logBox" ref={logBox}>
          {logs.filter((x) => raw || x.kind !== 'raw').length ? (
            logs
              .filter((x) => raw || x.kind !== 'raw')
              .map((x) => (
                <div className={'logLine ' + x.kind} key={x.id}>
                  <time>{x.time}</time>
                  <span>{x.message}</span>
                </div>
              ))
          ) : (
            <div className="empty">
              Events will appear here after you connect BleuIO.
            </div>
          )}
        </div>
      </section>
      <footer>
        BleuIO Virtual Peripheral ·{' '}
        <a
          href="https://www.bleuio.com/getting_started/docs/commands/"
          target="_blank"
          rel="noreferrer"
        >
          AT command reference
        </a>
      </footer>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
