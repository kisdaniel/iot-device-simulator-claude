import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { DeviceView } from '@iot-sim/shared';
import { ChannelEditor } from './channel-editor';
import { shellyTopics } from './device-labels';

function meter(profile: 'triphase' | 'monophase' = 'triphase'): DeviceView {
  const channel = (index: number, power: number) => ({
    index,
    power,
    voltage: 230,
    powerFactor: 1,
    frequency: 50,
    currentOverride: null,
    energyImportWh: 1000,
    energyExportWh: 0,
    energyUpdatedAt: '2026-12-01T10:00:00.000Z',
  });
  return {
    id: 'm1',
    name: 'Főmérő',
    type: 'shelly-3em-63',
    enabled: true,
    status: 'online',
    shelly: {
      generation: 3,
      deviceId: 'shelly3em63g3-a0b1c2d3e4f5',
      topicPrefix: null,
      rpcNtf: true,
      statusNtf: true,
      enableControl: true,
      addon: { enabled: false, sensorCount: 0 },
      emProfile: profile,
    },
    switches: [],
    sensors: [],
    channels: [channel(0, 230), channel(1, 460), channel(2, -100)],
  };
}

describe('ChannelEditor', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ChannelEditor],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // A DeviceStore induláskor betölti a listát; itt nem érdekes.
    http.match('/api/devices').forEach((r) => r.flush([]));
    http.verify();
  });

  function render(device = meter()) {
    const fixture = TestBed.createComponent(ChannelEditor);
    fixture.componentRef.setInput('device', device);
    fixture.componentRef.setInput('now', Date.parse('2026-12-01T10:00:00.000Z'));
    return fixture;
  }

  it('fázisonként mutatja az értékeket és az összeget', async () => {
    const fixture = render();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const row = el.querySelector('[data-testid=channel-0]')!;
    expect(row.textContent).toContain('A fázis');
    expect(row.textContent).toContain('1 A');
    expect(el.querySelector('[data-testid=channel-total]')?.textContent).toContain('590');
  });

  it('a teljesítmény mezője PUT kérést küld, a ± gomb előjelet vált', async () => {
    const fixture = render();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#ch-m1-1-power')!;
    input.value = '-750';
    input.dispatchEvent(new Event('change'));
    const req = http.expectOne('/api/devices/m1/channels/1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ power: -750 });
    req.flush(meter());

    el.querySelector<HTMLButtonElement>('[aria-label="C fázis előjelváltás"]')!.click();
    expect(http.expectOne('/api/devices/m1/channels/2').request.body).toEqual({ power: 100 });
  });

  it('érvénytelen értéknél nem küld kérést', async () => {
    const fixture = render();
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#ch-m1-0-voltage',
    )!;
    input.value = '400';
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(input.classList).toContain('is-invalid');
    http.expectNone('/api/devices/m1/channels/0');
  });

  it('monophase profilban csatornák és em1 topicok', async () => {
    const fixture = render(meter('monophase'));
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Csatorna 1');
    const topics = shellyTopics(meter('monophase')).map((r) => r.topic);
    expect(topics).toContain('shelly3em63g3-a0b1c2d3e4f5/status/em1:2');
    expect(topics).toContain('shelly3em63g3-a0b1c2d3e4f5/status/em1data:0');
    expect(shellyTopics(meter()).map((r) => r.topic)).toContain(
      'shelly3em63g3-a0b1c2d3e4f5/status/em:0',
    );
  });
});
