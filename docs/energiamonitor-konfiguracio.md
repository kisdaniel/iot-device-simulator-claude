# Energiamonitor – konfigurációs referencia

Az energiamonitor minden beállítása egy YAML (vagy JSON) fájlban van. Az útvonalát az `ENERGY_CONFIG` környezeti változó adja meg; alapból `./config/energy.yaml`, Dockerben és Kubernetesben `/config/energy.yaml`. Néhány beállítás környezeti változóval felülírható (lásd [Környezeti változók](#környezeti-változók)).

Hibás fájlnál a backend nem indul el, és egyszerre kiírja az összes hibát mérőnként és mezőnként, például `consumers[2].phase: lehetséges értékek: L1, L2, L3`.

Mintafájlok:

- [`energy-monitor/config/energy.example.yaml`](../energy-monitor/config/energy.example.yaml): hálózatra kötött rendszer (Fronius GEN24 + Smart Meter, Shelly és Tasmota fogyasztók), kommentekkel;
- [`energy-monitor/config/energy.island.example.yaml`](../energy-monitor/config/energy.island.example.yaml): szigetüzem, hálózati mérő nélkül;
- [`energy-monitor/config/energy.mock.yaml`](../energy-monitor/config/energy.mock.yaml): a fejlesztői mockhoz.

## A fájl felépítése

```yaml
mqtt: { … }                 # MQTT broker
publishIntervalMs: 1000     # általános időzítések
staleAfterMs: 30000
shellyPollIntervalMs: 15000
tasmotaPollIntervalMs: 10000
energy: { … }               # energiaösszesítés (SQLite)
auth: { … }                 # jelszóvédelem (opcionális)
grid: { … }                 # központi mérő; szigetüzemben elhagyható
sources: [ … ]              # áramforrások (inverter)
consumers: [ … ]            # mért fogyasztók
```

## Előjelek és mérleg

Minden teljesítmény watt (W), minden energia wattóra (Wh), fázisonként (L1, L2, L3).

| Csomópont | Pozitív érték |
| --- | --- |
| Hálózat (`grid`) | vételezés a hálózatból (negatív = betáplálás) |
| Áramforrás (`sources`) | termelés, AC kimenet (negatív = az inverter fogyaszt) |
| Akkumulátor | kisütés (negatív = töltés) |
| Fogyasztó (`consumers`) | fogyasztás |

```text
ház fogyasztása  = hálózat (ha van) + források
egyéb (nem mért) = max(0, ház fogyasztása − mért fogyasztók)      fázisonként
```

Ha egy mérő fordítva mér (pl. fordítva felszerelt áramváltó), a mérőnél `invert: true` megfordítja az előjelét.

## Általános beállítások

| Kulcs | Alap | Tartomány | Jelentés |
| --- | --- | --- | --- |
| `publishIntervalMs` | `1000` | 100–60 000 | Ennyi ms-onként megy pillanatkép a WebSocketre |
| `staleAfterMs` | `30000` | 1 000–3 600 000 | Ennyi ms adat nélkül egy mérő elérhetetlen, és 0 W-tal számít. Mérőnként felülírható |
| `shellyPollIntervalMs` | `15000` | 0–3 600 000 | `Shelly.GetStatus` lekérdezés MQTT RPC-n a Gen2+ eszközöknek; `0` = csak az eszköz saját üzenetei |
| `tasmotaPollIntervalMs` | `10000` | 0–3 600 000 | Tasmota `Status 10` lekérdezés; `0` = csak a `TelePeriod` üzenetek (a Tasmota alapból 300 s-onként küld) |

## `mqtt` – a broker

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `url` | `mqtt://localhost:1883` | `mqtt://`, `mqtts://`, `ws://` vagy `wss://` cím |
| `username` | – | Felhasználónév |
| `password` | – | Jelszó (inkább környezeti változóból: `MQTT_PASSWORD`, `MQTT_PASSWORD_FILE`) |
| `clientId` | `energy-monitor-<véletlen>` | Kliensazonosító. A Shelly RPC-válaszok a `<clientId>/rpc` topicra jönnek, ezért egy brokeren egyedinek kell lennie |

## `energy` – energiaösszesítés

A backend a pillanatképekből számolja az energiát, és óránként tárolja SQLite-ban (`DATA_DIR/energy.sqlite`).

| Kulcs | Alap | Tartomány | Jelentés |
| --- | --- | --- | --- |
| `enabled` | `true` | | Be/ki. Kikapcsolva a `/api/energy` 404-et ad, a felület időszakválasztója nem kap adatot |
| `sampleIntervalMs` | `1000` | 100–60 000 | Mintavétel az integráláshoz. A mintaköz tízszeresénél (legalább 10 s-nál) hosszabb kiesést nem számolja |
| `flushIntervalMs` | `60000` | 1 000–3 600 000 | Adatbázisba írás; leálláskor is ír |
| `timeZone` | `TZ` változó, ennek hiányában a rendszeré | IANA név | A nap, hét (hétfőtől), hónap és év határai, pl. `Europe/Budapest` |

## `auth` – jelszóvédelem

Opcionális. Ha nincs jelszó, a felület szabadon elérhető. Ha van, az adatok (REST, WebSocket) csak belépés után érhetők el; a `/api/health` nyitva marad.

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `passwordHash` | – | scrypt hash: `npm run -s hash-password -w energy-monitor/backend` |
| `password` | – | Sima jelszó (legalább 8 karakter). Nem javasolt; a `passwordHash`-sel együtt nem adható meg |
| `sessionTtlHours` | `720` | Ennyi óráig marad érvényes a belépés (1–8784) |
| `sessionSecret` | véletlen | A munkamenet-süti aláírókulcsa (legalább 32 karakter, pl. `openssl rand -hex 32`). Nélküle minden újraindításkor újra be kell lépni |

A jelszó megváltoztatása minden munkamenetet érvénytelenít. Ugyanarról az IP-ről 15 percen belül 10 hibás próbálkozás után a belépés átmenetileg tiltva van.

## Mérők: `grid`, `sources`, `consumers`

| Szerep | Darab | Megengedett típusok |
| --- | --- | --- |
| `grid` – központi mérő a betáplálási ponton | 0 vagy 1 | `fronius-meter`, `shelly-3em-gen3`, `shelly-gen2`, `shelly-gen1`, `tasmota` |
| `sources` – áramforrások | 0..n | `fronius-gen24` |
| `consumers` – mért fogyasztók | 0..n | `shelly-gen2`, `shelly-3em-gen3`, `shelly-gen1`, `tasmota` |

Ha nincs `grid`, a rendszer szigetüzemű (lásd [Szigetüzem](#szigetüzem)); ilyenkor legalább egy áramforrás kell.

### Minden mérőnél

| Kulcs | Kötelező | Alap | Jelentés |
| --- | --- | --- | --- |
| `id` | igen | | Egyedi azonosító: betű, szám, `-`, `_`, legfeljebb 64 karakter. A `rest` és a `house` foglalt |
| `name` | | az `id` | Megjelenő név |
| `type` | igen | | A mérő típusa (lásd lent) |
| `phases` | | típustól függ | `1` vagy `3` |
| `phase` | | `L1` | Egyfázisú mérőnél a fázis, amelyre a mért kör csatlakozik (`L1`, `L2`, `L3`) |
| `phaseMap` | | – | Háromfázisú mérőnél: a mérő 1., 2., 3. fázisa a házban melyik fázis, pl. `[L2, L3, L1]` |
| `invert` | | `false` | Az előjel megfordítása |
| `staleAfterMs` | | a globális; `shelly-gen1`-nél `90000` | Mérőnkénti elavulási idő (1 000–3 600 000 ms) |
| `icon` | | típustól függ | Ikon az ábrán (lásd [Ikonok](#ikonok)) |

**Fázisátrendezés (`phaseMap`).** Ha egy háromfázisú mérő fázisai nem ugyanabban a sorrendben vannak bekötve, mint a ház (vagy a főmérő), a `phaseMap` rendezi át őket. Például `phaseMap: [L2, L3, L1]` esetén a mérő A (első) fázisa a házban L2, a B fázisa L3, a C fázisa L1. A backend minden háromfázisú mérőtípusra egyformán alkalmazza, az ábrára és az energiaösszesítésre is. A fázisok azonosításához kapcsolj be egy ismert egyfázisú fogyasztót (pl. vízforralót), és nézd meg, melyik fázison ugrik meg a teljesítmény.

### `fronius-meter` – Fronius Smart Meter (REST)

A GEN24 inverterhez kötött Smart Meter a Solar API-n át (`GetMeterRealtimeData.cgi?Scope=System`, a `PowerReal_P_Phase_1..3` mezők). Csak `grid` lehet.

| Kulcs | Alap | Tartomány | Jelentés |
| --- | --- | --- | --- |
| `host` | kötelező | | Az inverter címe, pl. `http://192.168.1.101` |
| `deviceId` | `0` | 0–255 | A mérő azonosítója a válaszban (`Body.Data.<deviceId>`) |
| `pollIntervalMs` | `2000` | 500–600 000 | Lekérdezési időköz |
| `timeoutMs` | `1500` | 100–60 000 | Egy kérés időkorlátja; amíg egy kérés fut, a következő kimarad |
| `phases` | `3` | | |

### `fronius-gen24` – Fronius Symo/Primo GEN24 inverter (REST)

Az inverter AC teljesítménye, a napelem DC teljesítménye és az akku adatai (`GetPowerFlowRealtimeData.fcgi`), valamint a fázisarány (`3PInverterData`). Csak `sources` lehet. Ha az inverter akkut jelent, az ábrán külön csomópontként jelenik meg.

| Kulcs | Alap | Tartomány | Jelentés |
| --- | --- | --- | --- |
| `host` | kötelező | | Az inverter címe |
| `deviceId` | `1` | 0–255 | Az inverter azonosítója a Solar API-ban |
| `pollIntervalMs` | `2000` | 500–600 000 | A teljesítmény lekérdezése |
| `timeoutMs` | `1500` | 100–60 000 | Egy kérés időkorlátja |
| `phaseWeightsIntervalMs` | `20000` | 0–3 600 000 | A fázisarány (U·I fázisonként) lekérdezése; `0` = egyenlő elosztás a fázisok között |
| `phases` | `3` | | |

### `shelly-gen2` – Shelly Gen2/Gen3/Gen4, egy csatorna (MQTT)

Egyfázisú mérés egy komponensről: `<topicPrefix>/status/<komponens>`, `<topicPrefix>/events/rpc` (`NotifyStatus`), valamint `Shelly.GetStatus` lekérdezés a `<topicPrefix>/rpc` topicon.

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `topicPrefix` | kötelező | Az eszköz MQTT-előtagja (*Settings → MQTT → MQTT prefix*), alapból az eszköz azonosítója, pl. `shelly1pmg3-a8032abe54dc` |
| `component` | `switch:0` | `switch:N` (1PM, 2PM, Plus Plug), `cover:N` (2PM redőnymódban), `pm1:N` (PM Mini), `em1:N` (Pro EM, EM Gen3) |
| `phases` | `1` | Csak egyfázisú lehet |

A Shelly 2PM két kimenete két külön mérőként vehető fel ugyanazzal a `topicPrefix`-szel (`switch:0`, `switch:1`).

### `shelly-3em-gen3` – Shelly 3EM-63T Gen3 (MQTT)

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `topicPrefix` | kötelező | Az eszköz MQTT-előtagja, pl. `shelly3em63g3-a0b1c2d3e4f5` |
| `profile` | `triphase` | `triphase`: az `em:0` komponens `a/b/c_act_power` mezői; `monophase`: az `em1:0..2` komponensek |
| `phases` | `3` | Csak háromfázisú lehet; egyetlen csatornájához a `shelly-gen2` típus való `em1:N` komponenssel |

### `shelly-gen1` – Shelly Gen1 (MQTT)

A régi eszközök (1PM, Plug S, EM, 3EM) a `shellies/<id>/…` topicokra küldik a teljesítményt egyszerű számként. Ezek csak kb. 30 s-onként jelentenek, ezért az elavulási idő alapból 90 s.

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `topicPrefix` | kötelező | A teljes előtag, pl. `shellies/shelly-power-1` |
| `meter` | `relay` | `relay`: `<előtag>/relay/<channel>/power`; `emeter`: `<előtag>/emeter/<channel>/power` (EM, 3EM) |
| `channel` | `0` | A csatorna (0–15) |
| `phases` | `1` | Háromfázisú csak `meter: emeter` lehet: `emeter/0..2` = a mérő 1–3. fázisa |

### `tasmota` – Tasmota energiamérő (MQTT)

A `FullTopic` szerint `tele/<topic>/SENSOR` és `stat/<topic>/STATUS10`, mindkettőből az `ENERGY.Power` mező; a backend `tasmotaPollIntervalMs`-enként `Status 10` parancsot küld a `cmnd/<topic>/Status` topicra.

| Kulcs | Alap | Jelentés |
| --- | --- | --- |
| `topic` | kötelező | Az eszköz *Topic* beállítása (*Configuration → MQTT*), pl. `tasmota_A1B2C3` |
| `fullTopic` | `%prefix%/%topic%/` | Az eszköz *FullTopic* beállítása; tartalmaznia kell a `%prefix%` és a `%topic%` részt |
| `channel` | `0` | Többcsatornás eszköznél (a `Power` tömb) az egyfázisú méréshez használt elem |
| `phases` | `1` | Háromfázisúnál a `Power` tömb első három eleme = a mérő 1–3. fázisa |

Az SML-olvasós Tasmota-eszközök (okosmérő-leolvasók) saját mezőnevekkel küldenek; ezeket ez a típus nem kezeli.

## Ikonok

Az `icon` mező az ábrán a doboz ikonja. Lehet beépített név vagy bármely [Bootstrap Icons](https://icons.getbootstrap.com/) ikon `bi-` előtaggal (pl. `bi-battery-charging`, `bi-car-front`).

| Név | Eszköz | Név | Eszköz |
| --- | --- | --- | --- |
| `klima` | klíma | `bojler` | bojler |
| `hoszivattyu` | hőszivattyú | `fozolap` | főzőlap |
| `mosogep` | mosógép | `suto` | sütő |
| `mosogatogep` | mosogatógép | `tv` | TV |
| `szaritogep` | szárítógép | `szamitogep` | számítógép |
| `hutogep` | hűtő | `router` | router |
| `lampa` | lámpa | `ventilator` | ventilátor |
| `autotolto` | autótöltő | `medence` | medence |
| `dugalj` | dugalj (a fogyasztók alapértéke) | | |

Érvénytelen névnél a backend nem indul el. A `bi-` alakú neveknél csak a formát ellenőrzi; ha ilyen nevű ikon nincs, az ikon helye üres marad.

## Szigetüzem

Ha nincs hálózati csatlakozás, a `grid` elhagyható; ilyenkor legalább egy áramforrás kell. A ház fogyasztása az inverter(ek) AC kimenete, az „Egyéb (nem mért)” ebből és a mért fogyasztókból számolódik. Az ábrán a hálózat és a főmérő helyén egy „Szigetüzem” jelzés áll, a gyűjtősínt közvetlenül az inverter táplálja, az energiaösszesítésből a hálózat sorai kimaradnak.

```yaml
mqtt:
  url: mqtt://192.168.1.222:1883
  clientId: energy-monitor

# nincs grid: szigetüzem
sources:
  - id: inverter
    name: Fronius GEN24
    type: fronius-gen24
    host: http://192.168.1.101

consumers:
  - id: boiler
    name: Bojler
    type: shelly-gen2
    phase: L1
    topicPrefix: shelly1pmg3-a8032abe54dc
    icon: bojler
```

## Környezeti változók

| Változó | Alap | Jelentés |
| --- | --- | --- |
| `ENERGY_CONFIG` | `./config/energy.yaml` | A konfigurációs fájl |
| `PORT` | `3100` | HTTP és WebSocket port |
| `DATA_DIR` | `./data` | Az energiaadatbázis könyvtára (`energy.sqlite`); `:memory:` = memóriabeli |
| `PUBLIC_DIR` | `./public` | A frontend buildje (éles futáskor a backend szolgálja ki) |
| `LOG_LEVEL` | `info` | `error`, `warn`, `info`, `debug` |
| `TZ` | rendszer | Az energiaösszesítés időzónája, ha az `energy.timeZone` nincs megadva |
| `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_CLIENT_ID` | – | Felülírják a fájl `mqtt` beállításait |
| `MQTT_PASSWORD_FILE` | – | Az MQTT-jelszó fájlból |
| `AUTH_PASSWORD_HASH`, `AUTH_PASSWORD`, `AUTH_SESSION_SECRET` | – | Felülírják a fájl `auth` beállításait; mindegyik `_FILE` végződéssel fájlból is olvasható |

## Példák

**Hálózatra kötött rendszer, Fronius főmérővel és inverterrel, Shelly és Tasmota fogyasztókkal:**

```yaml
mqtt:
  url: mqtt://192.168.1.222:1883
  username: iot-monitor
  clientId: energy-monitor

energy:
  timeZone: Europe/Budapest

grid:
  id: main
  name: Főmérő
  type: fronius-meter
  host: http://192.168.1.101
  deviceId: 0

sources:
  - id: inverter
    name: Fronius GEN24
    type: fronius-gen24
    host: http://192.168.1.101
    deviceId: 1

consumers:
  - id: klima
    name: Hálószoba klíma
    type: shelly-gen2
    phase: L1
    topicPrefix: haloszoba-klima
    component: switch:0
    icon: klima

  - id: hoszivattyu
    name: Hőszivattyú
    type: shelly-3em-gen3
    topicPrefix: shelly3em63g3-xxxxxxxxxxxx
    phaseMap: [L2, L3, L1]
    icon: hoszivattyu

  - id: dugalj
    name: Mért dugalj
    type: shelly-gen1
    phase: L3
    topicPrefix: shellies/shelly-power-1

  - id: mosogep
    name: Mosógép
    type: tasmota
    phase: L2
    topic: tasmota_A1B2C3
    icon: mosogep

  - id: redony
    name: Nappali redőny
    type: shelly-gen2
    phase: L1
    topicPrefix: shellyplus2pm-xxxxxxxxxxxx
    component: cover:0
    icon: bi-door-closed
```

**Shelly 3EM-63T Gen3 mint főmérő** (Fronius nélkül):

```yaml
grid:
  id: main
  name: Főmérő
  type: shelly-3em-gen3
  topicPrefix: shelly3em63g3-a0b1c2d3e4f5
```

**Jelszóvédelem:**

```yaml
auth:
  passwordHash: "scrypt$16384$8$1$...$..."
  sessionTtlHours: 720
  sessionSecret: "<openssl rand -hex 32>"
```

Kubernetesben a jelszó és a munkamenet-titok inkább a Secretből jöjjön (`AUTH_PASSWORD_HASH`, `AUTH_SESSION_SECRET`); lásd [`energy-monitor/deploy/kubernetes`](../energy-monitor/deploy/kubernetes/README.md).
