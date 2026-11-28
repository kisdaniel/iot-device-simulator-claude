import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { DeviceView } from '@iot-sim/shared';
import { GroupForm } from './group-form';

const device: DeviceView = {
  id: 'd1',
  name: 'Nappali',
  type: 'shelly-2pm',
  enabled: true,
  status: 'online',
  shelly: {
    generation: 3,
    deviceId: 'shelly2pmg3-a8032abe54dc',
    topicPrefix: null,
    rpcNtf: true,
    statusNtf: true,
    enableControl: true,
    addon: { enabled: false, sensorCount: 0 },
  },
  switches: [
    { index: 0, output: false, source: 'init' },
    { index: 1, output: false, source: 'init' },
  ],
  sensors: [],
};

describe('GroupForm', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GroupForm],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function type(el: HTMLElement, selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('üres MQTT-névnél a megnevezésből képzett nevet mutatja', async () => {
    const fixture = TestBed.createComponent(GroupForm);
    http.expectOne('/api/devices').flush([device]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    type(el, '#groupName', 'Földszinti világítás');
    await fixture.whenStable();
    expect(el.querySelector('[data-testid=mqtt-hint] code')?.textContent).toBe(
      'foldszinti-vilagitas',
    );
    expect(el.querySelector<HTMLInputElement>('#groupMqttName')!.placeholder).toBe(
      'foldszinti-vilagitas',
    );
  });

  it('érvénytelen MQTT-név és üres megnevezés esetén nem küld kérést', async () => {
    const fixture = TestBed.createComponent(GroupForm);
    http.expectOne('/api/devices').flush([device]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    type(el, '#groupMqttName', 'nem jó/név');
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('#groupName')!.classList).toContain('is-invalid');
    expect(el.querySelector('#groupMqttName')!.classList).toContain('is-invalid');
    http.expectNone('/api/switch-groups');
  });

  it('kapcsolót vesz fel, töröl, majd elmenti a csoportot', async () => {
    const fixture = TestBed.createComponent(GroupForm);
    http.expectOne('/api/devices').flush([device]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    type(el, '#groupName', 'Nappali');
    const select = el.querySelector<HTMLSelectElement>('#groupAddSwitch')!;
    const addButton = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes('Hozzáadás'),
      )!;
    for (const value of ['d1:0', 'd1:1']) {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      addButton().click();
      await fixture.whenStable();
    }
    expect(el.querySelectorAll('[data-testid=members] button').length).toBe(2);
    expect(el.querySelector('#groupAddSwitch')).toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid=members] button')!.click();
    await fixture.whenStable();
    expect(el.querySelectorAll('[data-testid=members] button').length).toBe(1);

    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne('/api/switch-groups');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Nappali',
      mqttName: null,
      members: [{ deviceId: 'd1', switchIndex: 1 }],
    });
    req.flush({});
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/groups']);
  });

  it('szerkesztésnél betölti a csoportot és a szerver hibáját mutatja', async () => {
    const fixture = TestBed.createComponent(GroupForm);
    fixture.componentRef.setInput('id', 'g1');
    await fixture.whenStable();
    http.expectOne('/api/devices').flush([device]);
    http.expectOne('/api/switch-groups/g1').flush({
      id: 'g1',
      name: 'Nappali',
      mqttName: 'nappali',
      members: [{ deviceId: 'd1', switchIndex: 0 }],
      createdAt: '',
      updatedAt: '',
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLInputElement>('#groupMqttName')!.value).toBe('nappali');
    expect(el.querySelector('[data-testid=members]')?.textContent).toContain('Nappali');

    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne('/api/switch-groups/g1');
    expect(req.request.method).toBe('PUT');
    req.flush(
      { message: 'az MQTT-csoportnév már foglalt' },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    expect(el.querySelector('.alert-danger')?.textContent).toContain('már foglalt');
  });
});
