import {
  buildInputResponse,
  buildReadRequest,
  crc16,
  decodeTelemetry,
  FrameAssembler,
  INPUT_REGISTER_COUNT,
  REG,
} from './protocol.js';

const hex = (b: Buffer) => b.toString('hex').match(/../g)!.join(' ');

function registers(
  values: Partial<Record<keyof typeof REG, number>>,
): number[] {
  const regs = Array.from({ length: INPUT_REGISTER_COUNT }, () => 0);
  for (const [key, value] of Object.entries(values))
    regs[REG[key as keyof typeof REG]] = value!;
  return regs;
}

describe('protokoll', () => {
  it('a teljes input-blokk kérése a leírás szerinti bájtsor (big-endian CRC)', () => {
    expect(hex(buildReadRequest())).toBe('11 04 00 00 00 55 a5 32');
    expect(hex(crc16(Buffer.from([0x11, 0x04, 0x00, 0x00, 0x00, 0x55])))).toBe(
      'a5 32',
    );
  });

  it('a 85 regiszteres válasz 175 bájt, és visszaolvasható', () => {
    const frame = buildInputResponse(registers({ TOTAL_INPUT: 350 }));
    expect(frame.length).toBe(175);
    const [decoded] = new FrameAssembler().push(frame);
    expect(decoded.fn).toBe(4);
    expect(decoded.registers[REG.TOTAL_INPUT]).toBe(350);
  });

  it('a darabokban érkező keretet összerakja, az előtte lévő szemetet eldobja', () => {
    const errors: string[] = [];
    const assembler = new FrameAssembler((e) => errors.push(e));
    const frame = buildInputResponse(registers({ SOC: 894 }));
    const chunks = [
      Buffer.from([0xaa, 0xbb]),
      frame.subarray(0, 20),
      frame.subarray(20, 100),
      frame.subarray(100),
    ];
    const frames = chunks.flatMap((c) => assembler.push(c));
    expect(frames).toHaveLength(1);
    expect(frames[0].registers[REG.SOC]).toBe(894);
    expect(errors[0]).toMatch(/eldobva/);
    expect(assembler.pending).toBe(0);
  });

  it('hibás CRC-jű keretet nem fogad el, a következő jó keretet igen', () => {
    const assembler = new FrameAssembler();
    const bad = buildInputResponse(registers({ SOC: 100 }));
    bad[10] ^= 0xff;
    const good = buildInputResponse(registers({ SOC: 500 }));
    const frames = assembler.push(Buffer.concat([bad, good]));
    expect(frames.map((f) => f.registers[REG.SOC])).toEqual([500]);
  });

  it('két keret egy értesítésben', () => {
    const a = buildInputResponse(registers({ SOC: 1 }));
    const b = buildInputResponse(registers({ SOC: 2 }));
    expect(
      new FrameAssembler()
        .push(Buffer.concat([a, b]))
        .map((f) => f.registers[REG.SOC]),
    ).toEqual([1, 2]);
  });
});

describe('decodeTelemetry', () => {
  it('skálázás, számolt AC bemenet és akkuirány, kimenetek bitjei', () => {
    const t = decodeTelemetry(
      registers({
        DC_INPUT: 200,
        TOTAL_INPUT: 350,
        TOTAL_OUTPUT: 120,
        SOC: 894,
        REMAINING_MINUTES: 0,
        AC_OUTPUT_VOLTAGE: 2301,
        AC_OUTPUT_FREQUENCY: 500,
        AC_INPUT_VOLTAGE: 2298,
        AC_INPUT_FREQUENCY: 5002,
        OUTPUTS: (1 << 1) | (1 << 2) | (1 << 9) | (1 << 12),
      }),
    )!;
    expect(t).toEqual({
      soc: 89.4,
      totalInput: 350,
      dcInput: 200,
      acInput: 150,
      totalOutput: 120,
      battery: -230,
      remainingMinutes: null,
      acOutputVoltage: 230.1,
      acOutputFrequency: 50,
      acInputVoltage: 229.8,
      acInputFrequency: 50.02,
      outputs: {
        acInput: true,
        acOutput: true,
        usb: true,
        dc: false,
        light: true,
      },
    });
  });

  it('kisütésnél a hátralévő idő és a pozitív akkuérték', () => {
    const t = decodeTelemetry(
      registers({ TOTAL_OUTPUT: 400, REMAINING_MINUTES: 310 }),
    )!;
    expect(t.battery).toBe(400);
    expect(t.remainingMinutes).toBe(310);
  });

  it('túl rövid regiszterblokkra null', () => {
    expect(decodeTelemetry(Array.from({ length: 40 }, () => 0))).toBeNull();
  });
});
