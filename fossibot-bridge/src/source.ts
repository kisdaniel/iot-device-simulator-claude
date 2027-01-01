import type { Telemetry } from './protocol.js';

/** Az adatok forrása: a valódi BLE-kapcsolat vagy a szimulátor. */
export interface TelemetrySource {
  /** Indítás; a forrás maga tartja fenn a kapcsolatot (újracsatlakozással). */
  start(handlers: SourceHandlers): void;
  stop(): Promise<void>;
}

export interface SourceHandlers {
  telemetry(value: Telemetry): void;
  connection(connected: boolean): void;
}
