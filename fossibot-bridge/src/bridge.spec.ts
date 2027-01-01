import { Bridge, type Publisher } from './bridge.js';
import { ConfigError, loadConfig } from './config.js';
import type { Telemetry } from './protocol.js';
import type { SourceHandlers, TelemetrySource } from './source.js';

class FakeSource implements TelemetrySource {
  handlers!: SourceHandlers;
  start(handlers: SourceHandlers) {
    this.handlers = handlers;
  }
  async stop() {}
}

class FakePublisher implements Publisher {
  messages: { topic: string; payload: unknown; retain: boolean }[] = [];
  connected = true;
  publish(topic: string, payload: string, retain: boolean) {
    this.messages.push({ topic, payload: JSON.parse(payload), retain });
  }
  async end() {}
}

const telemetry: Telemetry = {
  soc: 80,
  totalInput: 300,
  dcInput: 300,
  acInput: 0,
  totalOutput: 100,
  battery: -200,
  remainingMinutes: null,
  acOutputVoltage: 230,
  acOutputFrequency: 50,
  acInputVoltage: 0,
  acInputFrequency: 0,
  outputs: {
    acInput: false,
    acOutput: true,
    usb: false,
    dc: false,
    light: false,
  },
};

describe('Bridge', () => {
  it('a mérést <topic>/state-re küldi retained JSON-ként, kapcsolatvesztéskor connected: false', () => {
    const config = loadConfig({ FOSSIBOT_MAC: 'aa:bb:cc:dd:ee:ff' });
    const source = new FakeSource();
    const publisher = new FakePublisher();
    const bridge = new Bridge(config, source, publisher);
    bridge.start();
    source.handlers.connection(true);
    source.handlers.telemetry(telemetry);
    source.handlers.connection(false);
    source.handlers.connection(false); // ismételt jelzés nem küld újra

    expect(publisher.messages.map((m) => m.topic)).toEqual([
      'fossibot/aabbccddeeff/state',
      'fossibot/aabbccddeeff/state',
    ]);
    expect(publisher.messages[0]).toMatchObject({
      retain: true,
      payload: { connected: true, soc: 80, battery: -200 },
    });
    expect(publisher.messages[1].payload).toEqual({
      ts: expect.any(String),
      connected: false,
    });
    expect(bridge.status()).toMatchObject({
      mqttConnected: true,
      bleConnected: false,
      lastTelemetryAt: expect.any(String),
    });
  });
});

describe('loadConfig', () => {
  it('alapértékek és a MAC-címből képzett topic', () => {
    const c = loadConfig({
      FOSSIBOT_MAC: 'aa-bb-cc-dd-ee-ff',
      MQTT_URL: 'mqtt://broker:1883',
    });
    expect(c).toMatchObject({
      mac: 'AA:BB:CC:DD:EE:FF',
      topic: 'fossibot/aabbccddeeff',
      pollIntervalMs: 30_000,
      healthPort: 8080,
      simulate: false,
    });
  });

  it('szimulációnál nem kell MAC; hibás értékeknél minden hibát jelez', () => {
    expect(loadConfig({ SIMULATE: '1' }).topic).toBe('fossibot/simulated');
    try {
      loadConfig({
        FOSSIBOT_MAC: 'nem-mac',
        POLL_INTERVAL_MS: '10',
        MQTT_URL: 'http://x',
      });
      throw new Error('nem dobott hibát');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).problems).toEqual([
        expect.stringMatching(/^FOSSIBOT_MAC/),
        expect.stringMatching(/^MQTT_URL/),
        expect.stringMatching(/^POLL_INTERVAL_MS/),
      ]);
    }
  });
});
