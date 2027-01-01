import NodeBle from 'node-ble';
import type { BridgeConfig } from './config.js';
import { log } from './log.js';
import {
  buildReadRequest,
  decodeTelemetry,
  FN_READ_INPUT,
  FrameAssembler,
  NOTIFY_UUID,
  SERVICE_UUID,
  WRITE_UUID,
} from './protocol.js';
import type { SourceHandlers, TelemetrySource } from './source.js';

type Bluetooth = NodeBle.Bluetooth;
type Device = NodeBle.Device;
type GattCharacteristic = NodeBle.GattCharacteristic;

const MIN_RECONNECT_MS = 2000;
const DISCOVERY_TIMEOUT_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A powerbox BLE-kapcsolata a gép BlueZ-én át (D-Bus, node-ble). Csatlakozik,
 * feliratkozik az értesítésekre, lekérdez, és megszakadáskor exponenciális
 * visszalépéssel újracsatlakozik. Ha 3 lekérdezési időközön át nem jön érvényes
 * keret, a kapcsolatot halottnak tekinti és újraépíti.
 */
export class BleSource implements TelemetrySource {
  private bluetooth: Bluetooth | null = null;
  private destroy: (() => void) | null = null;
  private device: Device | null = null;
  private notify: GattCharacteristic | null = null;
  private running = false;
  private lastFrameAt = 0;
  private lastError = '';
  private wake: (() => void) | null = null;
  private readonly assembler = new FrameAssembler((reason) =>
    log.debug(`BLE keret: ${reason}`),
  );
  private readonly request = buildReadRequest();

  constructor(private readonly config: BridgeConfig) {}

  start(handlers: SourceHandlers): void {
    this.running = true;
    void this.loop(handlers);
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    await this.closeConnection();
    this.destroy?.();
    this.destroy = null;
    this.bluetooth = null;
  }

  private async loop(handlers: SourceHandlers): Promise<void> {
    let delay = MIN_RECONNECT_MS;
    while (this.running) {
      try {
        await this.connect(handlers);
        delay = MIN_RECONNECT_MS;
        this.lastError = '';
        await this.serve(); // a kapcsolat végéig fut
      } catch (err) {
        const message = (err as Error).message ?? String(err);
        if (message !== this.lastError) log.warn(`BLE: ${message}`);
        this.lastError = message;
      }
      handlers.connection(false);
      await this.closeConnection();
      if (!this.running) break;
      log.info(`BLE: újracsatlakozás ${Math.round(delay / 1000)} s múlva`);
      await sleep(delay);
      delay = Math.min(delay * 2, this.config.reconnectMaxMs);
    }
  }

  private async connect(handlers: SourceHandlers): Promise<void> {
    if (!this.bluetooth) {
      const ble = NodeBle.createBluetooth();
      this.bluetooth = ble.bluetooth;
      this.destroy = () => ble.destroy();
    }
    const adapter = this.config.adapter
      ? await this.bluetooth.getAdapter(this.config.adapter)
      : await this.bluetooth.defaultAdapter();
    const mac = this.config.mac!;
    log.info(`BLE: ${mac} keresése`);
    let startedDiscovery = false;
    if (!(await adapter.isDiscovering())) {
      await adapter.startDiscovery();
      startedDiscovery = true;
    }
    let device: Device;
    try {
      device = await adapter.waitDevice(mac, DISCOVERY_TIMEOUT_MS);
    } finally {
      if (startedDiscovery)
        await adapter.stopDiscovery().catch(() => undefined);
    }
    this.device = device;
    log.info(`BLE: csatlakozás (${await device.getName().catch(() => mac)})`);
    await device.connect();
    device.once('disconnect', () => {
      log.warn('BLE: a kapcsolat megszakadt');
      this.wake?.();
    });

    const gatt = await device.gatt();
    const service = await gatt.getPrimaryService(SERVICE_UUID);
    const notify = await service.getCharacteristic(NOTIFY_UUID);
    const write = await service.getCharacteristic(WRITE_UUID);
    this.assembler.reset();
    notify.on('valuechanged', (chunk: Buffer) => {
      for (const frame of this.assembler.push(chunk)) {
        if (frame.fn !== FN_READ_INPUT) continue;
        const telemetry = decodeTelemetry(frame.registers);
        if (!telemetry) continue;
        this.lastFrameAt = Date.now();
        handlers.telemetry(telemetry);
      }
    });
    // Előbb az értesítés, csak utána a kérés, különben a válasz elveszhet.
    await notify.startNotifications();
    this.notify = notify;
    handlers.connection(true);
    log.info('BLE: kapcsolódva');

    this.lastFrameAt = Date.now();
    this.poll = async () => {
      this.assembler.reset();
      await write.writeValueWithoutResponse(this.request);
    };
    await this.poll();
  }

  private poll: (() => Promise<void>) | null = null;

  /** A kapcsolat fenntartása: időnkénti lekérdezés és a válaszok figyelése. */
  private async serve(): Promise<void> {
    const interval = this.config.pollIntervalMs;
    while (this.running && this.device) {
      const disconnected = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), interval);
        this.wake = () => {
          clearTimeout(timer);
          resolve(true);
        };
      });
      this.wake = null;
      if (disconnected || !this.running) return;
      if (Date.now() - this.lastFrameAt > 3 * interval)
        throw new Error('nem érkezik adat, a kapcsolat újraépítése');
      await this.poll?.();
    }
  }

  private async closeConnection(): Promise<void> {
    const notify = this.notify;
    const device = this.device;
    this.notify = null;
    this.device = null;
    this.poll = null;
    if (notify) {
      notify.removeAllListeners('valuechanged');
      await notify.stopNotifications().catch(() => undefined);
    }
    if (device) {
      device.removeAllListeners('disconnect');
      await device.disconnect().catch(() => undefined);
    }
  }
}
