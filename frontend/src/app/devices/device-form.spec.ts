import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DeviceForm } from './device-form';

describe('DeviceForm – fázis', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DeviceForm],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.match('/api/devices').forEach((r) => r.flush([]));
    http.verify();
  });

  async function render() {
    const fixture = TestBed.createComponent(DeviceForm);
    http.match('/api/devices').forEach((r) => r.flush([]));
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function choose(el: HTMLElement, selector: string, value: string): void {
    const select = el.querySelector<HTMLSelectElement>(selector)!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  it('egyfázisú eszköznél választható, és a felvételkor elküldi', async () => {
    const { fixture, el } = await render();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(el.querySelector('#phase')).not.toBeNull();

    const name = el.querySelector<HTMLInputElement>('#name')!;
    name.value = 'Bojler';
    name.dispatchEvent(new Event('input'));
    choose(el, '#phase', 'L3');
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/devices');
    expect(req.request.body).toMatchObject({ type: 'shelly-1pm', name: 'Bojler', phase: 'L3' });
    req.flush({ ...req.request.body, id: 'x', switches: [], sensors: [], status: 'online' });
  });

  it('háromfázisú eszköznél (3EM-63, Symo) nincs fázisválasztó', async () => {
    const { fixture, el } = await render();
    choose(el, '#type', 'shelly-3em-63');
    await fixture.whenStable();
    expect(el.querySelector('#phase')).toBeNull();

    choose(el, '#type', 'fronius-gen24');
    await fixture.whenStable();
    expect(el.querySelector('#phase')).toBeNull();
    choose(el, '#phases', '1: 1');
    await fixture.whenStable();
    expect(el.querySelector('#phase')).not.toBeNull();
  });
});
