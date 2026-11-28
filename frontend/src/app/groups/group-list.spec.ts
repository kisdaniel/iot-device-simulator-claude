import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { GroupList } from './group-list';

describe('GroupList', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GroupList],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('üres állapotot és az Új csoport gombot mutatja', async () => {
    const fixture = TestBed.createComponent(GroupList);
    http.match('/api/devices').forEach((r) => r.flush([]));
    http.expectOne('/api/switch-groups').flush([]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Még nincs csoport');
    expect(el.querySelector('[data-testid=new-group]')?.getAttribute('href')).toBe('/groups/new');
  });

  it('listázza a csoportot, törléskor DELETE kérést küld', async () => {
    const fixture = TestBed.createComponent(GroupList);
    http.match('/api/devices').forEach((r) => r.flush([]));
    http.expectOne('/api/switch-groups').flush([
      {
        id: 'g1',
        name: 'Nappali',
        mqttName: 'nappali',
        members: [{ deviceId: 'x', switchIndex: 0 }],
        createdAt: '',
        updatedAt: '',
      },
    ]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Nappali');
    expect(el.querySelector('code')?.textContent).toBe('nappali');
    expect(el.textContent).toContain('1 kapcsoló');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    [...el.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Törlés'))!
      .click();
    const req = http.expectOne('/api/switch-groups/g1');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
    await fixture.whenStable();
    expect(el.textContent).toContain('Még nincs csoport');
  });
});
