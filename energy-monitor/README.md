# Energiamonitor

Önálló kis alkalmazás, amely élőben mutatja a ház energiafolyamát: mennyit vételez vagy táplál be a hálózatból, mennyit termel a Fronius GEN24 inverter (napelem, akku), és mennyit fogyasztanak a Shelly mérővel mért áramkörök. Egy sematikus vezetékezési ábrán animáció jelzi, merre folyik az energia, energiamérleg (fázisok összege) vagy háromfázisú nézetben. A főmérő külön mutatja a fázisonként összesített vételezést (→) és betáplálást (←). Az energia óránként SQLite-ba kerül, és időszakonként (óra, nap, hét, hónap, év) is megjeleníthető.

A követelményeket a [specifikáció](../docs/energiamonitor-specifikacio.md) írja le.

```text
Shelly mérők ──MQTT──┐
                     ├─► backend (NestJS, :3100) ──WebSocket /ws──► frontend (Angular)
Fronius GEN24 ──REST─┘
```

## Gyors kipróbálás valódi eszköz nélkül

A mock beépített MQTT brokert és ál-Fronius szervert indít, és a [config/energy.mock.yaml](config/energy.mock.yaml) összes mérőjét szimulálja, egymással összhangban.

```bash
npm install
npm run build -w energy-monitor/shared
npm run start:energy-mock                     # 1. terminál: broker :1883, Fronius :8081
ENERGY_CONFIG=../config/energy.mock.yaml \
  npm run start:energy-backend                # 2. terminál: http://localhost:3100
npm run start:energy-frontend                 # 3. terminál: http://localhost:4300
```

A szimulátorral is használható: a szimulátorban felvett Shelly 1PM/2PM, Shelly 3EM-63, Tasmota és Fronius GEN24 (Smart Meterrel) eszközök ugyanazokat az üzeneteket, ill. Solar API-válaszokat adják, mint a valódiak. A konfigurációt a szimulátor maga generálja: Home Assistant oldal > Energiamonitor fül (`POST /api/energy-monitor/config`); a szimulátor generált `docker-compose.yml`-jébe az energiamonitor szolgáltatásként is kérhető.

## Jelszóvédelem

Opcionális: ha a konfigurációban (vagy környezeti változóban) van jelszó, a felület belépőoldallal indul, és az adatok (REST és WebSocket) csak belépés után érhetők el. A `/api/health` nyitva marad a Kubernetes életjel-ellenőrzéséhez.

```bash
npm run -s hash-password -w energy-monitor/backend   # bekéri a jelszót, kiírja a hash-t
```

```yaml
auth:
  passwordHash: "scrypt$16384$8$1$...$..."
  sessionTtlHours: 720     # 30 napig marad belépve
  sessionSecret: "..."     # openssl rand -hex 32; nélküle újraindításkor újra be kell lépni
```

| Környezeti változó | Jelentés |
| --- | --- |
| `AUTH_PASSWORD_HASH` (`_FILE`) | A jelszó hash-e; felülírja a fájl `auth` részét |
| `AUTH_PASSWORD` (`_FILE`) | Sima jelszó (nem javasolt; csak ha nincs hash) |
| `AUTH_SESSION_SECRET` (`_FILE`) | A munkamenet-süti aláírókulcsa (legalább 32 karakter) |

A belépés HttpOnly, SameSite=Strict sütivel történik; HTTPS mögött (`X-Forwarded-Proto: https`) a süti Secure. Ugyanarról az IP-ről 15 percen belül 10 hibás próbálkozás után a belépés átmenetileg tiltva van. A jelszó megváltoztatása minden munkamenetet érvénytelenít.

## Kubernetes

A kész manifestek és a lépésenkénti leírás (kép építése amd64-re és arm64-re, géphez kötött kötet, konfiguráció, jelszó Secretből): [deploy/kubernetes](deploy/kubernetes/README.md). A `.github/workflows/energy-monitor-image.yml` a `main` ág minden változásakor elkészíti a `ghcr.io/<tulajdonos>/energy-monitor` képet.

## Futtatás

**Dockerrel** (a tároló gyökeréből):

```bash
cp energy-monitor/config/energy.example.yaml energy-monitor/config/energy.yaml   # majd szerkeszd
docker compose --profile energy up --build
```

A konténer a repó gyökeréhez képest az `energy-monitor/config/` mappát csatolja `/config`-ként (a gyökérben lévő `config/` a szimulátoré). A brokert az `energy.yaml` `mqtt.url` mezője adja meg; a compose saját mosquitto-jához `mqtt://mosquitto:1883` kell.

A felület: <http://localhost:3100>. Önállóan: `docker build -f energy-monitor/Dockerfile -t energy-monitor:latest .`, majd a konfigurációs mappát `/config`-ra csatolva kell indítani.

**Fejlesztéshez:** `npm run start:energy-backend` (a `config/energy.yaml`-t olvassa) és `npm run start:energy-frontend` (a 4300-as porton, az `/api` és `/ws` hívásokat a 3100-as portra proxyzza).

## Konfiguráció

A **teljes konfigurációs referencia** (minden kulcs, alapérték, tartomány, mérőtípus, ikon, környezeti változó és példák, a szigetüzemet is beleértve): [docs/energiamonitor-konfiguracio.md](../docs/energiamonitor-konfiguracio.md). Az alábbi táblázatok áttekintésnek szólnak.

A mérőket egy YAML fájl írja le; a teljes, kommentezett minta: [config/energy.example.yaml](config/energy.example.yaml). Hibás fájlnál a backend nem indul el, és mérőnként, mezőnként kiírja az összes hibát.

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `mqtt.url` | `mqtt://localhost:1883` | Broker (`mqtt://`, `mqtts://`, `ws://`, `wss://`) |
| `mqtt.username`, `mqtt.password` | – | Hitelesítés |
| `mqtt.clientId` | véletlen | Kliensazonosító; a Shelly RPC-válaszok a `<clientId>/rpc` topicra jönnek |
| `publishIntervalMs` | `1000` | Ennyi ms-onként megy pillanatkép a WebSocketre |
| `staleAfterMs` | `30000` | Ennyi ms adat nélkül a mérő elérhetetlen, és 0 W-tal számít |
| `shellyPollIntervalMs` | `15000` | `Shelly.GetStatus` lekérdezés MQTT RPC-n; `0` = csak az eszköz saját üzenetei |
| `tasmotaPollIntervalMs` | `10000` | Tasmota `Status 10` lekérdezés; `0` = csak a `TelePeriod` üzenetek (a Tasmota alapból 300 s-onként küld, ilyenkor a mérőnél `staleAfterMs` is kell) |
| `energy.enabled` | `true` | Energiaösszesítés be/ki |
| `energy.sampleIntervalMs` | `1000` | Mintavétel az integráláshoz (ms) |
| `energy.flushIntervalMs` | `60000` | Adatbázisba írás (ms); leálláskor is ír |
| `energy.timeZone` | `TZ` / rendszer | A nap, hét (hétfőtől), hónap, év határainak időzónája |
| `grid` | – | A központi mérő (legfeljebb egy); szigetüzemben elhagyható, ilyenkor legalább egy áramforrás kell |
| `sources` | `[]` | Áramforrások (egyelőre csak Fronius GEN24) |
| `consumers` | `[]` | Mért fogyasztók |

**Ikonok:** minden mérőnél megadható egy `icon`, ami az ábrán a doboz ikonja lesz. Lehet beépített név: `klima`, `hoszivattyu`, `mosogep`, `mosogatogep`, `szaritogep`, `hutogep`, `lampa`, `autotolto`, `bojler`, `fozolap`, `suto`, `tv`, `szamitogep`, `router`, `ventilator`, `medence`, `dugalj`. Lehet bármely [Bootstrap Icons](https://icons.getbootstrap.com/) ikon is `bi-` előtaggal, pl. `icon: bi-cup-hot`. A klíma, a hőszivattyú, a mosógép, a mosogatógép, a szárítógép, a hűtő és a sütő saját rajz, mert ezek nincsenek a Bootstrap Icons készletben; a többi a Bootstrap Icons (MIT licenc) ikonja. Ha nincs megadva, a fogyasztó egy dugalj ikont kap.

**Fázisátrendezés:** háromfázisú mérőnél a `phaseMap` adja meg, hogy a mérő 1., 2. és 3. fázisa a házban melyik fázis, pl. `phaseMap: [L2, L3, L1]`. Ha nincs megadva, a sorrend L1, L2, L3. Minden háromfázisú mérőtípusra érvényes (Fronius mérő és inverter, Shelly 3EM, Gen1 3EM, Tasmota), az ábrára és az energiaösszesítésre is.

**Minden mérőnél:** `id` (egyedi; a `rest` foglalt), `name`, `type`, `phases` (`1` vagy `3`), egyfázisúnál `phase` (`L1`/`L2`/`L3`), szükség esetén `invert: true`, ha a mérő fordítva mér, és `staleAfterMs`, ha az adott mérőnél más elavulási idő kell (Gen1-nél alapból 90 000, mert csak kb. 30 s-onként küld).

**Gen1 vagy Gen2+?** A Gen1 eszközök `shellies/<id>/…` topicokra küldenek, a Gen2/3/4 eszközök `<előtag>/status/…` és `<előtag>/events/rpc` topicokra. A `http://<eszköz-IP>/shelly` válaszában a Gen2+ eszközöknél van `"gen"` mező, a Gen1-nél nincs.

| `type` | Eszköz | Szerep | Saját mezők |
| --- | --- | --- | --- |
| `tasmota` | Tasmota energiamérő (Sonoff POW, Athom, PZEM, ADE7953…) | főmérő, fogyasztó | `topic` (az eszköz *Topic* beállítása), `fullTopic` (alap: `%prefix%/%topic%/`), `channel` (alap: `0`; többcsatornás eszköznél a `Power` tömb eleme); háromfázisúnál a `Power` tömb első három eleme = a mérő 1–3. fázisa |
| `shelly-gen1` | Shelly Gen1 (1PM, Plug S, EM, 3EM…), `shellies/…` topicok | főmérő, fogyasztó | `topicPrefix` (teljes, pl. `shellies/shelly-power-1`), `meter`: `relay` (alap) vagy `emeter`, `channel` (alap: `0`); háromfázisú csak `emeter` lehet (`emeter/0..2` = L1..L3) |
| `shelly-gen2` | Shelly Gen2/3/4 egycsatornás mérés (1PM, 2PM, Plus Plug, PM Mini, Pro EM…) | főmérő, fogyasztó | `topicPrefix`, `component`: `switch:N` (alap: `switch:0`), `cover:N` (2PM redőnymódban), `pm1:N` vagy `em1:N` |
| `shelly-3em-gen3` | Shelly 3EM-63T Gen3 | főmérő, fogyasztó | `topicPrefix`, `profile`: `triphase` (`em:0`, alap) vagy `monophase` (`em1:0..2` = L1..L3) |
| `fronius-meter` | Fronius Smart Meter az inverteren át | főmérő | `host`, `deviceId` (alap: `0`), `pollIntervalMs` (`2000`), `timeoutMs` (`1500`) |
| `fronius-gen24` | Fronius Symo/Primo GEN24 | forrás | `host`, `deviceId` (alap: `1`), `pollIntervalMs` (`2000`), `timeoutMs` (`1500`), `phaseWeightsIntervalMs` (`20000`; `0` = nincs lekérdezés, egyenlő elosztás) |

A Shelly 2PM két kimenete két külön fogyasztóként vehető fel ugyanazzal a `topicPrefix`-szel.

| Környezeti változó | Alap | Jelentés |
| --- | --- | --- |
| `PORT` | `3100` | HTTP és WebSocket port |
| `ENERGY_CONFIG` | `./config/energy.yaml` | A konfigurációs fájl útvonala |
| `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_PASSWORD_FILE`, `MQTT_CLIENT_ID` | – | Felülírják a fájl `mqtt` beállításait |
| `DATA_DIR` | `./data` | Az energiaadatbázis (`energy.sqlite`) könyvtára; Dockerben `/data` kötet |
| `PUBLIC_DIR` | `./public` | A frontend buildje (éles futáskor a backend szolgálja ki) |
| `LOG_LEVEL` | `info` | `error`, `warn`, `info` vagy `debug` |

## Előjelek és mérleg

Minden érték watt, fázisonként.

- **Hálózat:** + = vételezés, − = betáplálás.
- **Inverter:** + = termelés (AC). **Akku:** + = kisütés, − = töltés.
- **Fogyasztó:** + = fogyasztás.
- **Ház** = hálózat (ha van) + inverter; **egyéb (nem mért)** = max(0, ház − mért fogyasztók). Szigetüzemben (nincs `grid`) a ház fogyasztása az inverter kimenete.

## Energiaösszesítés

A backend a pillanatképekből számolja az energiát (W × idő), és óránként, csomópontonként tárolja SQLite-ban:

- **Főmérő:** fázisonként a vételezés és a betáplálás, valamint az energiamérleg szerinti (a fázisok pillanatnyi összegéből számolt) vételezés és betáplálás.
- **Fogyasztók, ház, egyéb:** fázisonként és összesen a fogyasztás.
- **Inverter:** AC termelés; **napelem:** DC termelés; **akku:** kisütés és töltés.

Az elérhetetlen mérő nem számít, és a 10 s-nál hosszabb kiesést (pl. leállás) sem integrálja. Ha a fogyasztók nem férnek ki egy sorban, az ábra több sorba töri őket; a sorokat a főmérő utáni függőleges gerincvezeték köti össze. Mobilon (640 px alatt) függőleges elrendezés jelenik meg: felül a hálózat és a főmérő, alattuk a bal szélen futó sínről jobbra, egymás alatt az inverter (alatta a napelem és az akku), a fogyasztók és a nem mért rész, kompakt sorokban.

A felületen az ábra fölötti választóval (Pillanatnyi, Óra, Nap, Hét, Hónap, Év) az aktuális időszak összesítése jelenik meg minden elemnél, Wh-ban, illetve kWh-ban. A főmérő energiamérleg nézetben a mérleg szerinti, 3 fázis nézetben a fázisonkénti vételezést és betáplálást mutatja.

## Adatforrások

**Tasmota (MQTT).** A `FullTopic` szerint `tele/<topic>/SENSOR` (TelePeriod-onként) és `stat/<topic>/STATUS10`, mindkettőből az `ENERGY.Power` mező. A backend `tasmotaPollIntervalMs`-enként `Status 10` parancsot küld a `cmnd/<topic>/Status` topicra, így nem kell kivárni a TelePeriodot. A szimulátor Tasmota-eszközei ugyanezt a formátumot küldik.

**Shelly Gen1 (MQTT).** `<előtag>/relay/<n>/power`, illetve `<előtag>/emeter/<n>/power`, egyszerű számértékkel (W). A többi topic (`energy`, `temperature` stb.) nem kell.

**Shelly Gen2+ (MQTT).** `<előtag>/status/<komponens>` (általános állapotüzenetek), `<előtag>/events/rpc` (`NotifyStatus`, `NotifyFullStatus`), valamint időközönként `Shelly.GetStatus` kérés az `<előtag>/rpc` topicra. Így az az eszköz is mér, amelyen az állapotüzenetek ki vannak kapcsolva.

**Fronius (Solar API v1, REST).** Minden lekérdezés időközét a konfiguráció adja meg, eszközönként: `pollIntervalMs` a mérő, ill. az inverter teljesítményének lekérdezése, `phaseWeightsIntervalMs` az inverter fázisarányáé, `timeoutMs` egy kérés időkorlátja. A lassú válasz nem halmozódik: amíg egy kérés fut, a következő kimarad.

- `GET /solar_api/v1/GetMeterRealtimeData.cgi?Scope=System`: a Smart Meter `PowerReal_P_Phase_1..3` mezői.
- `GET /solar_api/v1/GetPowerFlowRealtimeData.fcgi`: inverter AC (`Inverters.<id>.P`), napelem (`P_PV`), akku (`P_Akku`, `SOC`).
- `GET /solar_api/v1/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=<id>&DataCollection=3PInverterData`: fázisonkénti U·I, ebből az inverter teljesítményének fázisok közti aránya (`phaseWeightsIntervalMs`-enként frissül; ha nem érhető el, egyenlő elosztás).

> Curl-lel idézőjelbe kell tenni a több paraméteres URL-t, különben a shell a `&` jelnél kettévágja (és a Fronius `Parameter 'DataCollection' missing.` hibát ad).

## API

| Végpont | Leírás |
| --- | --- |
| `ws://<host>:3100/ws` | Csatlakozáskor azonnal, majd `publishIntervalMs`-enként: `{ "type": "snapshot", "data": EnergySnapshot }` |
| `GET /api/snapshot` | Ugyanez a pillanatkép REST-en |
| `GET /api/energy?period=hour\|day\|week\|month\|year` | Az aktuális időszak energiája csomópontonként (Wh): `pos`/`neg` fázisonként, `posSum`/`negSum` mérleg szerint (`EnergySummary`) |
| `GET /api/health` | `{ "status": "ok", "mqttConnected": true }` (belépés nélkül is) |
| `GET /api/auth/status` | `{ "enabled": true, "authenticated": false }` |
| `POST /api/auth/login` | `{ "password": "…" }` → 204 és munkamenet-süti; hibás jelszónál 401, túl sok próbálkozásnál 429 |
| `POST /api/auth/logout` | Kijelentkezés (a süti törlése) |

Az `EnergySnapshot` típusát az [energy-monitor/shared](shared/src/index.ts) csomag írja le.

## Felépítés és tesztek

```text
energy-monitor/
  shared/     közös típusok (pillanatkép, WebSocket üzenet)
  backend/    NestJS: konfiguráció, Shelly MQTT, Fronius REST, mérleg, WebSocket
    scripts/  mock-devices.mjs – fejlesztői mock
    test/     e2e teszt és valódi Fronius válaszok (fixtures)
  frontend/   Angular: WebSocket kliens, sematikus SVG ábra
  config/     minta- és mock-konfiguráció
```

| Parancs | Mit csinál |
| --- | --- |
| `npm run build:energy` | A három csomag fordítása |
| `npm test -w energy-monitor/backend` | Egységtesztek: konfiguráció, Shelly és Fronius feldolgozás, mérleg |
| `npm run test:e2e -w energy-monitor/backend` | Memóriabeli broker és ál-Fronius szerver, REST és WebSocket |
| `npm test -w energy-monitor/frontend -- --watch=false` | Az ábra elrendezése és az áramlás iránya |
| `npm run lint -w energy-monitor/backend` | Statikus ellenőrzés |
