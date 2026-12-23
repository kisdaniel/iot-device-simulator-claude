import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  FroniusResponseError,
  froniusNumber,
  parseInverterPhaseWeights,
  parseMeterData,
  parsePowerFlow,
  splitInverterPower,
} from './fronius-parser.js';

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../test/fixtures', name),
      'utf8',
    ),
  );

describe('Fronius Smart Meter (GetMeterRealtimeData, Scope=System)', () => {
  it('a valódi válaszból fázisonként olvassa a hatásos teljesítményt', () => {
    expect(
      parseMeterData(fixture('fronius-meter-system.json'), 0, 3, null),
    ).toEqual([792.7, 387.3, -54.7]);
  });

  it('egyfázisú mérőnél a megadott fázisra teszi az értéket', () => {
    expect(
      parseMeterData(fixture('fronius-meter-system.json'), 0, 1, 'L2'),
    ).toEqual([0, 792.7, 0]);
  });

  it('Scope=Device (lapos) választ is elfogad', () => {
    const flat = {
      Body: {
        Data: {
          PowerReal_P_Phase_1: 1,
          PowerReal_P_Phase_2: 2,
          PowerReal_P_Phase_3: 3,
        },
      },
    };
    expect(parseMeterData(flat, 0, 3, null)).toEqual([1, 2, 3]);
  });

  it('nem létező mérőazonosítónál érthető hibát ad', () => {
    expect(() =>
      parseMeterData(fixture('fronius-meter-system.json'), 5, 3, null),
    ).toThrow(/elérhető: 0/);
  });

  it('hibakódnál kivételt dob', () => {
    const response = {
      Head: { Status: { Code: 255, Reason: 'Parameter missing' } },
      Body: { Data: {} },
    };
    expect(() => parseMeterData(response, 0, 3, null)).toThrow(
      FroniusResponseError,
    );
  });
});

describe('Fronius inverter', () => {
  it('a PowerFlow válaszból az AC teljesítményt, a napelem- és akkuadatokat olvassa', () => {
    expect(parsePowerFlow(fixture('fronius-powerflow.json'), 1)).toEqual({
      inverterAc: 1850,
      extra: { pv: 2150, battery: -250, soc: 76.5 },
    });
  });

  it('éjjel a null P_PV 0 W napelemteljesítmény', () => {
    const response = {
      Body: {
        Data: {
          Inverters: { '1': { P: 0 } },
          Site: { P_PV: null, P_Akku: null },
        },
      },
    };
    expect(parsePowerFlow(response, 1).extra).toEqual({
      pv: 0,
      battery: null,
      soc: null,
    });
  });

  it('a 3PInverterData {Value, Unit} mezőiből U·I arányokat számol', () => {
    const weights = parseInverterPhaseWeights(
      fixture('fronius-inverter-3p.json'),
    )!;
    expect(weights[0]).toBeCloseTo(235.6709 * 0.2421961, 3);
    expect(weights[1]).toBeCloseTo(241.4927 * 0.2487855, 3);
  });

  it('a teljesítményt az arányok szerint osztja szét, arány nélkül egyenlően', () => {
    const split = splitInverterPower(3000, 3, null, [1, 1, 2]);
    expect(split).toEqual([750, 750, 1500]);
    expect(splitInverterPower(300, 3, null, null)).toEqual([100, 100, 100]);
    expect(splitInverterPower(300, 1, 'L3', null)).toEqual([0, 0, 300]);
  });

  it('froniusNumber a lapos és a {Value} alakot is érti', () => {
    expect(froniusNumber(5)).toBe(5);
    expect(froniusNumber({ Value: 7, Unit: 'W' })).toBe(7);
    expect(froniusNumber(null)).toBeNull();
  });
});
