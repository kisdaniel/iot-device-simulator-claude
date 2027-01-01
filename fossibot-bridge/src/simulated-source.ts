import {
  buildInputResponse,
  decodeTelemetry,
  FrameAssembler,
  INPUT_REGISTER_COUNT,
  REG,
} from './protocol.js';
import type { SourceHandlers, TelemetrySource } from './source.js';

/**
 * Szimulált powerbox BLE nélkül: napszakra emlékeztető napelemes töltés,
 * változó fogyasztás, töltöttség. A valódi úttal azonos módon Modbus-kereten és
 * a keret-összerakón át dekódol, így a teljes feldolgozás kipróbálható.
 */
export class SimulatedSource implements TelemetrySource {
  private timer: NodeJS.Timeout | null = null;
  private soc = 650; // ‰
  private readonly assembler = new FrameAssembler();

  constructor(private readonly intervalMs = 5000) {}

  start(handlers: SourceHandlers): void {
    handlers.connection(true);
    const tick = () => {
      const t = Date.now() / 1000;
      const dc = Math.max(
        0,
        Math.round(300 + 250 * Math.sin(t / 120) + (Math.random() - 0.5) * 40),
      );
      const ac = Math.random() < 0.3 ? 0 : Math.round(150 + Math.random() * 30);
      const output = Math.round(
        120 + 80 * Math.abs(Math.sin(t / 45)) + Math.random() * 20,
      );
      const input = dc + ac;
      this.soc = Math.min(
        1000,
        Math.max(
          50,
          this.soc + ((input - output) * this.intervalMs) / 3_600_000 / 2.048,
        ),
      );
      const registers = Array.from({ length: INPUT_REGISTER_COUNT }, () => 0);
      registers[REG.DC_INPUT] = dc;
      registers[REG.TOTAL_INPUT] = input;
      registers[REG.TOTAL_OUTPUT] = output;
      registers[REG.AC_OUTPUT_VOLTAGE] = 2301;
      registers[REG.AC_OUTPUT_FREQUENCY] = 500;
      registers[REG.AC_INPUT_VOLTAGE] = ac ? 2298 : 0;
      registers[REG.AC_INPUT_FREQUENCY] = ac ? 5000 : 0;
      registers[REG.OUTPUTS] = (ac ? 1 << 1 : 0) | (1 << 2) | (1 << 9);
      registers[REG.SOC] = Math.round(this.soc);
      registers[REG.REMAINING_MINUTES] =
        output > input
          ? Math.round((((this.soc / 1000) * 2048) / (output - input)) * 60)
          : 0;
      // Két darabban, mint egy kis MTU-jú BLE-kapcsolaton.
      const frame = buildInputResponse(registers);
      const frames = [
        ...this.assembler.push(frame.subarray(0, 100)),
        ...this.assembler.push(frame.subarray(100)),
      ];
      for (const f of frames) {
        const telemetry = decodeTelemetry(f.registers);
        if (telemetry) handlers.telemetry(telemetry);
      }
    };
    tick();
    this.timer = setInterval(tick, this.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
