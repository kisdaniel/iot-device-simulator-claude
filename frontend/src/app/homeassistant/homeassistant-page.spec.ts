import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { DeviceView } from '@iot-sim/shared';
import { DEFAULT_COMPOSE_OPTIONS } from '@iot-sim/shared';
import { COMPOSE_DEBOUNCE_MS, HomeAssistantPage } from './homeassistant-page';

function device(id: string, name: string): DeviceView {
  return {
    id,
    name,
    type: 'shelly-1pm',
    enabled: true,
    status: 'online',
    shelly: {
      generation: 3,
      deviceId: `shelly1pmg3-${id}`,
      topicPrefix: null,
      rpcNtf: true,
      statusNtf: true,
      enableControl: true,
      addon: { enabled: false, sensorCount: 0 },
    },
    switches: [{ index: 0, output: false, source: 'init' }],
    sensors: [],
  };
}

const result = (deviceCount: number) => ({
  yaml: 'mqtt:\n  switch: []\n',
  compose: 'services:\n  homeassistant: {}\n',
  deviceCount,
  entityCount: deviceCount,
  warnings: [],
});

describe('HomeAssistantPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HomeAssistantPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const broker = {
    host: 'localhost',
    port: 1883,
    tls: false,
    username: null,
    hasPassword: false,
    managedByEnv: false,
    connection: { status: 'connected' },
  };
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const energyResult = {
    yaml: 'mqtt:\n  url: mqtt://mosquitto:1883\n',
    meters: [
      {
        key: 'a1:0',
        id: 'bojler',
        name: 'Bojler',
        role: 'consumer',
        type: 'shelly-gen2',
        phases: 1,
        phase: 'L1',
      },
    ],
    gridCandidates: [],
    gridId: null,
    warnings: ['Nincs hálózati mérő.'],
  };

  /** Az energiamonitor-konfiguráció függő kérései; az utolsó törzsét adja. */
  function flushEnergy(): Record<string, unknown> | undefined {
    const requests = http.match('/api/energy-monitor/config');
    requests.forEach((r) => r.flush(energyResult));
    return requests.at(-1)?.request.body;
  }

  /** Kiszolgálja az induló kéréseket: eszközök, broker, konfiguráció, alap-compose. */
  async function start(devices = [device('a1', 'Bojler'), device('b2', 'Lámpa')]) {
    const fixture = TestBed.createComponent(HomeAssistantPage);
    http.expectOne('/api/devices').flush(devices);
    await fixture.whenStable();
    http
      .expectOne((r) => r.url === '/api/homeassistant/config' && !r.params.has('ids'))
      .flush(result(devices.length));
    await fixture.whenStable();
    // Az űrlap az előnézettel együtt jelenik meg, és előtölti a külső broker mezőit.
    // A compose űrlapja és az energiamonitor fül is lekéri a brokerbeállítást.
    http.match('/api/broker').forEach((r) => r.flush(broker));
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    flushEnergy();
    const compose = http.expectOne('/api/homeassistant/compose');
    expect(compose.request.method).toBe('POST');
    expect(compose.request.body).toEqual(DEFAULT_COMPOSE_OPTIONS);
    compose.flush({ compose: 'services:\n  homeassistant: {}\n', warnings: [] });
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('minden eszközzel generál, a kiválasztás szerint szűr, és a letöltés követi', async () => {
    const { fixture, element } = await start();
    expect(element.querySelector('pre')?.textContent).toContain('mqtt:');
    expect(element.textContent).toContain('2 eszköz, 2 entitás');

    element.querySelector<HTMLInputElement>('#ha-b2')!.click();
    await fixture.whenStable();
    const req = http.expectOne((r) => r.url === '/api/homeassistant/config');
    expect(req.request.params.get('ids')).toBe('a1');
    req.flush(result(1));
    await fixture.whenStable();

    const link = element.querySelector<HTMLAnchorElement>('a[download]')!;
    expect(link.getAttribute('href')).toBe('/api/homeassistant/config.yaml?ids=a1');

    // Egyik eszköz sem: nincs kérés, mert az üres ids mindet jelentené.
    element.querySelector<HTMLInputElement>('#ha-a1')!.click();
    await fixture.whenStable();
    http.expectNone('/api/homeassistant/config');
    expect(element.querySelector('pre')).toBeNull();
    expect(element.textContent).toContain('Válassz ki legalább egy eszközt.');
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    flushEnergy();
    http.verify();
  });

  it('a compose fül a beállítások szerint POST-tal frissül, hibás mezőnél tilt, és a jelszó nem kerül URL-be', async () => {
    const { fixture, element } = await start();
    element.querySelectorAll<HTMLButtonElement>('.nav-link')[1].click();
    await fixture.whenStable();
    expect(element.querySelector('pre')?.textContent).toContain('homeassistant: {}');
    expect(element.querySelector('[data-testid="save-hint"]')?.textContent).toContain(
      'homeassistant/packages/iot_simulator.yaml',
    );
    expect(element.querySelector('[data-testid="data-hint"]')?.textContent).toContain('mosquitto/');
    const download = () =>
      element.querySelector<HTMLButtonElement>('button[data-testid="download"]')!;
    expect(download().disabled).toBe(false);

    // Jelszavas védelem jelszó nélkül: hiba, nincs kérés, a letöltés tiltva.
    element.querySelector<HTMLInputElement>('#composeAuth')!.click();
    await fixture.whenStable();
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    http.expectNone('/api/homeassistant/compose');
    expect(element.textContent).toContain('A felhasználónév kötelező.');
    expect(download().disabled).toBe(true);

    const type = (selector: string, value: string) => {
      const input = element.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('#composeAuthUsername', 'iot');
    type('#composeAuthPassword', 'titok');
    element.querySelector<HTMLInputElement>('#composeNodeRed')!.click();
    await fixture.whenStable();
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    const req = http.expectOne('/api/homeassistant/compose');
    expect(req.request.urlWithParams).toBe('/api/homeassistant/compose');
    expect(req.request.body).toMatchObject({
      mosquitto: { enabled: true, auth: { username: 'iot', password: 'titok' } },
      nodeRed: { enabled: true },
    });
    req.flush({ compose: 'services: {}\n', warnings: ['A jelszó olvasható formában van.'] });
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="warnings"]')?.textContent).toContain(
      'olvasható formában',
    );
    expect(element.querySelector('[data-testid="data-hint"]')?.textContent).toContain('node-red/');
    expect(download().disabled).toBe(false);

    // A letöltés is POST, a beállításokkal a törzsben.
    URL.createObjectURL = () => 'blob:teszt';
    URL.revokeObjectURL = () => undefined;
    download().click();
    const file = http.expectOne('/api/homeassistant/docker-compose.yml');
    expect(file.request.method).toBe('POST');
    expect(file.request.body.mosquitto.auth.password).toBe('titok');
    file.flush(new Blob(['services: {}']));

    // Fülváltás után a beírt adatok megmaradnak.
    element.querySelectorAll<HTMLButtonElement>('.nav-link')[0].click();
    element.querySelectorAll<HTMLButtonElement>('.nav-link')[1].click();
    await fixture.whenStable();
    expect(element.querySelector<HTMLInputElement>('#composeAuthPassword')!.value).toBe('titok');
    flushEnergy();
    http.verify();
  });

  it('az energiamonitor fül a compose brokerével generál, a fázis és a cél állítható', async () => {
    const { fixture, element } = await start();
    element.querySelector<HTMLButtonElement>('[data-testid="energy-tab"]')!.click();
    await fixture.whenStable();
    expect(element.querySelector('pre')?.textContent).toContain('mqtt://mosquitto:1883');
    expect(element.querySelector('[data-testid="save-hint"]')?.textContent).toContain(
      'energy-monitor/config/energy.yaml',
    );
    expect(element.querySelector('[data-testid="warnings"]')?.textContent).toContain(
      'Nincs hálózati mérő.',
    );

    const phase = element.querySelector<HTMLSelectElement>('[aria-label="Bojler fázisa"]')!;
    phase.value = 'L3';
    phase.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    expect(flushEnergy()).toMatchObject({
      phases: { 'a1:0': 'L3' },
      mqtt: { url: 'mqtt://mosquitto:1883', username: null },
      simulatorUrl: 'http://host.docker.internal:3000',
    });

    const target = element.querySelector<HTMLSelectElement>('#energyTarget')!;
    target.value = 'standalone';
    target.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await sleep(COMPOSE_DEBOUNCE_MS + 50);
    expect(flushEnergy()).toMatchObject({
      mqtt: { url: 'mqtt://localhost:1883' },
      simulatorUrl: location.origin,
    });

    URL.createObjectURL = () => 'blob:teszt';
    URL.revokeObjectURL = () => undefined;
    element.querySelector<HTMLButtonElement>('button[data-testid="download"]')!.click();
    const file = http.expectOne('/api/energy-monitor/energy.yaml');
    expect(file.request.method).toBe('POST');
    file.flush(new Blob(['mqtt: {}']));
    http.verify();
  });
});
