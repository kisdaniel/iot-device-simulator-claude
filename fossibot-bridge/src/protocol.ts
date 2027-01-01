/**
 * A FOSSiBOT F2400 (BrightEMS) BLE protokollja: Modbus RTU keretek egy saját
 * GATT-szolgáltatáson. A közösség által visszafejtett leírás alapján
 * (https://github.com/ceeah/fossibot_ble, docs/fossibot.md), saját megvalósítás.
 */

export const SERVICE_UUID = '0000a002-0000-1000-8000-00805f9b34fb';
/** Kérés: írás válasz nélkül. */
export const WRITE_UUID = '0000c304-0000-1000-8000-00805f9b34fb';
/** Válasz: értesítés. */
export const NOTIFY_UUID = '0000c305-0000-1000-8000-00805f9b34fb';

export const DEVICE_ADDRESS = 0x11;
export const FN_READ_HOLDING = 0x03;
export const FN_READ_INPUT = 0x04;
export const INPUT_REGISTER_COUNT = 85;

/** Modbus CRC-16; a FOSSiBOT a szabványostól eltérően big-endian sorrendben várja. */
export function crc16(data: Uint8Array): Buffer {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return Buffer.from([(crc >> 8) & 0xff, crc & 0xff]);
}

/** Regiszterolvasó kérés, alapból a teljes input-blokk: 11 04 00 00 00 55 A5 32. */
export function buildReadRequest(
  start = 0,
  count = INPUT_REGISTER_COUNT,
  fn = FN_READ_INPUT,
  address = DEVICE_ADDRESS,
): Buffer {
  const body = Buffer.from([
    address,
    fn,
    (start >> 8) & 0xff,
    start & 0xff,
    (count >> 8) & 0xff,
    count & 0xff,
  ]);
  return Buffer.concat([body, crc16(body)]);
}

export interface ModbusFrame {
  address: number;
  fn: number;
  /** Olvasó válasznál a 16 bites regiszterértékek (big-endian). */
  registers: number[];
}

/**
 * Az értesítésekben darabokban érkező bájtfolyamból teljes, CRC-helyes kereteket rak össze.
 * Hibás vagy ismeretlen bájtoknál átszinkronizál a következő eszközcímre.
 */
export class FrameAssembler {
  private buffer = Buffer.alloc(0);

  constructor(private readonly onError: (reason: string) => void = () => {}) {}

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }

  get pending(): number {
    return this.buffer.length;
  }

  push(chunk: Uint8Array): ModbusFrame[] {
    this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
    const frames: ModbusFrame[] = [];
    for (;;) {
      const start = this.buffer.indexOf(DEVICE_ADDRESS);
      if (start < 0) {
        if (this.buffer.length)
          this.onError(`${this.buffer.length} bájt eldobva (nincs eszközcím)`);
        this.buffer = Buffer.alloc(0);
        break;
      }
      if (start > 0) {
        this.onError(`${start} bájt eldobva a keret előtt`);
        this.buffer = this.buffer.subarray(start);
      }
      const length = this.expectedLength();
      if (length === null) break; // még nem érkezett meg a fejléc
      if (length < 0) {
        this.buffer = this.buffer.subarray(1); // ismeretlen funkciókód: tovább keresünk
        continue;
      }
      if (this.buffer.length < length) break; // a keret többi része még úton van
      const frame = this.buffer.subarray(0, length);
      const body = frame.subarray(0, length - 2);
      if (!crc16(body).equals(frame.subarray(length - 2))) {
        this.onError('hibás CRC, újraszinkronizálás');
        this.buffer = this.buffer.subarray(1);
        continue;
      }
      this.buffer = this.buffer.subarray(length);
      frames.push(decodeFrame(body));
    }
    return frames;
  }

  /** A keret teljes hossza a fejlécből; null, ha még kevés a bájt; −1 ismeretlen funkciónál. */
  private expectedLength(): number | null {
    if (this.buffer.length < 3) return null;
    const fn = this.buffer[1];
    if (fn & 0x80) return 5; // kivétel: cím, funkció, kód, CRC
    if (fn === FN_READ_HOLDING || fn === FN_READ_INPUT)
      return 3 + this.buffer[2] + 2;
    if (fn === 0x06 || fn === 0x10) return 8; // írás visszaigazolása
    return -1;
  }
}

function decodeFrame(body: Buffer): ModbusFrame {
  const fn = body[1];
  const registers: number[] = [];
  if ((fn === FN_READ_HOLDING || fn === FN_READ_INPUT) && body.length >= 3) {
    const count = body[2];
    for (let i = 0; i + 1 < count; i += 2)
      registers.push(body.readUInt16BE(3 + i));
  }
  return { address: body[0], fn, registers };
}

/** A powerbox állapota a kiolvasott input regiszterekből. */
export interface Telemetry {
  /** Töltöttség, %. */
  soc: number;
  /** Teljes bemenet (AC + DC), W. */
  totalInput: number;
  /** DC bemenet (napelem, autó), W. */
  dcInput: number;
  /** AC bemenet (teljes − DC), W. */
  acInput: number;
  /** Teljes kimenet, W. */
  totalOutput: number;
  /** Akkumulátor: kimenet − bemenet; pozitív = kisütés, negatív = töltés (veszteség nélkül), W. */
  battery: number;
  /** Hátralévő idő kisütésnél, perc; null, ha nincs értelme (pl. töltés közben 0). */
  remainingMinutes: number | null;
  acOutputVoltage: number;
  acOutputFrequency: number;
  acInputVoltage: number;
  acInputFrequency: number;
  outputs: {
    acInput: boolean;
    acOutput: boolean;
    usb: boolean;
    dc: boolean;
    light: boolean;
  };
}

export const REG = {
  DC_INPUT: 4,
  TOTAL_INPUT: 6,
  AC_OUTPUT_VOLTAGE: 18,
  AC_OUTPUT_FREQUENCY: 19,
  AC_INPUT_VOLTAGE: 21,
  AC_INPUT_FREQUENCY: 22,
  TOTAL_OUTPUT: 39,
  OUTPUTS: 41,
  SOC: 56,
  REMAINING_MINUTES: 59,
} as const;

const round1 = (value: number) => Math.round(value * 10) / 10;
const bit = (value: number, n: number) => ((value >> n) & 1) === 1;

/** Az input regiszterek (0-tól kezdődő blokk) dekódolása; null, ha a blokk túl rövid. */
export function decodeTelemetry(
  registers: readonly number[],
): Telemetry | null {
  if (registers.length <= REG.REMAINING_MINUTES) return null;
  const r = (i: number) => registers[i];
  const totalInput = r(REG.TOTAL_INPUT);
  const dcInput = r(REG.DC_INPUT);
  const totalOutput = r(REG.TOTAL_OUTPUT);
  const outputs = r(REG.OUTPUTS);
  const remaining = r(REG.REMAINING_MINUTES);
  return {
    soc: round1(r(REG.SOC) / 10),
    totalInput,
    dcInput,
    acInput: Math.max(0, totalInput - dcInput),
    totalOutput,
    battery: totalOutput - totalInput,
    remainingMinutes: remaining > 0 ? remaining : null,
    acOutputVoltage: round1(r(REG.AC_OUTPUT_VOLTAGE) / 10),
    acOutputFrequency: round1(r(REG.AC_OUTPUT_FREQUENCY) / 10),
    acInputVoltage: round1(r(REG.AC_INPUT_VOLTAGE) / 10),
    acInputFrequency: Math.round(r(REG.AC_INPUT_FREQUENCY)) / 100,
    outputs: {
      acInput: bit(outputs, 1),
      acOutput: bit(outputs, 2),
      usb: bit(outputs, 9),
      dc: bit(outputs, 10),
      light: bit(outputs, 12),
    },
  };
}

/** Teszteléshez és a szimulátorhoz: egy 0x04-es válaszkeret a megadott regiszterekből. */
export function buildInputResponse(
  registers: readonly number[],
  address = DEVICE_ADDRESS,
): Buffer {
  const body = Buffer.alloc(3 + registers.length * 2);
  body[0] = address;
  body[1] = FN_READ_INPUT;
  body[2] = registers.length * 2;
  registers.forEach((value, i) =>
    body.writeUInt16BE(value & 0xffff, 3 + i * 2),
  );
  return Buffer.concat([body, crc16(body)]);
}
