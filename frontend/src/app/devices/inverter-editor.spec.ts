import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { DeviceView } from '@iot-sim/shared';
import { froniusEndpoints, typeLabel } from './device-labels';
import { InverterEditor } from './inverter-editor';

const at = '2026-12-01T10:00:00.000Z';

function gen24(hasBattery = true): DeviceView {
  const channel = (index: number, power: number) => ({
    index,
    power,
    voltage: 230,
    powerFactor: 1,
    frequency: 50,
    currentOverride: null,
    energyImportWh: 0,
    energyExportWh: 0,
    energyUpdatedAt: at,
  });
  return {
    id: 'f1',
    name: 'Symo',
    type: 'fronius-gen24',
    enabled: true,
    status: 'online',
    fronius: {
      deviceId: 'gen24-a1b2c3',
      phases: 3,
      inverterDeviceId: 1,
      hasMeter: true,
      meterDeviceId: 0,
      hasBattery,
    },
    switches: [],
    sensors: [],
    channels: [channel(0, -800), channel(1, 100), channel(2, 100)],
    inverter: {
      pvPower: 2150,
      batteryPower: -250,
      soc: 76.5,
      voltages: [230, 230, 230],
      energyTotalWh: 0,
      energyUpdatedAt: at,
    },
  };
}

describe('InverterEditor', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [InverterEditor],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.match('/api/devices').forEach((r) => r.flush([]));
    http.verify();
  });

  function render(device = gen24()) {
    const fixture = TestBed.createComponent(InverterEditor);
    fixture.componentRef.setInput('device', device);
    fixture.componentRef.setInput('now', Date.parse(at));
    return fixture;
  }

  it('az AC teljesítményt, a hálózatot és a fogyasztást számolja', async () => {
    const fixture = render();
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid=inverter-summary]',
    )!.textContent!;
    expect(text).toContain('1900 W');
    expect(text).toContain('-600 W');
    expect(text).toContain('betáplálás');
    expect(text).toContain('1300 W');
  });

  it('a napelem mezője PUT kérést küld; akku nélkül nincs akkumező', async () => {
    const fixture = render();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#inv-f1-pv')!;
    input.value = '3000';
    input.dispatchEvent(new Event('change'));
    const req = http.expectOne('/api/devices/f1/inverter');
    expect(req.request.body).toEqual({ pvPower: 3000 });
    req.flush(gen24());

    const noBattery = render(gen24(false));
    await noBattery.whenStable();
    expect((noBattery.nativeElement as HTMLElement).querySelector('#inv-f1-battery')).toBeNull();
  });

  it('típusnév és Solar API végpontok', () => {
    expect(typeLabel(gen24())).toBe('Fronius Symo GEN24 Plus');
    expect(froniusEndpoints(gen24()).map((r) => r.topic)).toContain(
      '/api/fronius/gen24-a1b2c3/solar_api/v1/GetMeterRealtimeData.cgi?Scope=System',
    );
  });
});
