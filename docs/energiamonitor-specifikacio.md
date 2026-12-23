# Energiamonitor – rövid specifikáció

Állapot: 2026-12-23

## Cél

Egy kis, önálló alkalmazás, amely élőben mutatja, mennyit vételez vagy táplál be a ház a hálózatból, mennyit termel az inverter, és mennyit fogyasztanak a mért fogyasztók. Egy sematikus „vezetékezési” ábrán látszik, merre folyik az energia, energiamérleg vagy háromfázisú nézetben.

A szimulátorral együtt is használható: a szimulált Shelly eszközök ugyanazokat az MQTT-üzeneteket küldik, mint a valódiak, így az energiamonitor hardver nélkül is kipróbálható.

## Hatókör

**Része**

- Önálló backend (NestJS) és frontend (Angular) ugyanebben a tárolóban, az `energy-monitor/` mappában, saját npm workspace-ekkel, saját porttal és Docker-képpel. A szimulátor kódjától független.
- Shelly Gen1 és Gen2/Gen3/Gen4, valamint Tasmota mérők olvasása MQTT-n.
- Shelly 3EM-63T Gen3 (háromfázisú mérő) olvasása MQTT-n.
- Fronius Symo/Primo GEN24 inverter és a hozzá kötött Fronius Smart Meter olvasása REST-en (Solar API v1).
- Élő adatok küldése a frontendnek WebSocketen.
- Sematikus energiafolyam-ábra egy- és háromfázisú nézettel.

**Nem része**

- Idősoros grafikonok (görbék). Az energia óránként összesítve tárolódik, és időszakonként (óra, nap, hét, hónap, év) jeleníthető meg.
- Vezérlés (kapcsolás, inverterbeállítás).
- Más gyártók mérői.
- Felhasználókezelés (több felhasználó, jogosultságok). Opcionálisan egyetlen jelszóval védhető (E-18).
- A konfiguráció szerkesztése a felületről: csak fájlból jön.

## Fogalmak és előjelek

Minden érték watt (W), fázisonként (L1, L2, L3).

| Csomópont | Mi ez | Pozitív érték jelentése |
| --- | --- | --- |
| Hálózat (főmérő) | A betáplálási ponton lévő központi mérő | Vételezés a hálózatból (negatív = betáplálás) |
| Áramforrás | Fronius GEN24 inverter (AC kimenet) | Termelés (negatív = az inverter fogyaszt, pl. hálózatról tölti az akkut) |
| Fogyasztó | Shelly mérővel mért áramkör | Fogyasztás |
| Egyéb (nem mért) | Számolt érték | A mért fogyasztókkal nem lefedett fogyasztás |

**Mérleg fázisonként:**

```text
ház fogyasztása = hálózat + források összege
egyéb (nem mért) = max(0, ház fogyasztása − mért fogyasztók összege)
```

A nem mért rész fázisonként legalább 0: a mérési pontatlanságból adódó negatív eltérés nem jelenik meg.

Mérőnként megadható, hogy fordítva mér (`invert: true`), pl. fordítva felszerelt áramváltónál.

## Támogatott mérők

| Típus (`type`) | Eszköz | Fázis | Kapcsolat | Szerep |
| --- | --- | --- | --- | --- |
| `tasmota` | Tasmota energiamérő | 1 vagy 3 | MQTT | főmérő, fogyasztó |
| `shelly-gen1` | Shelly Gen1: 1PM, Plug S, EM, 3EM stb. | 1 (EM/3EM: 3 is) | MQTT | főmérő, fogyasztó |
| `shelly-gen2` | Shelly 1PM, 2PM, Plus Plug, PM Mini, Pro EM stb. (Gen2/3/4) | 1 | MQTT | főmérő, fogyasztó |
| `shelly-3em-gen3` | Shelly 3EM-63T Gen3 | 3 | MQTT | főmérő, fogyasztó |
| `fronius-meter` | Fronius Smart Meter a GEN24 inverteren át | 3 (vagy 1) | REST | főmérő |
| `fronius-gen24` | Fronius Symo/Primo GEN24 inverter | 3 (vagy 1) | REST | forrás |

**Tasmota (MQTT).** `tele/<topic>/SENSOR` és `stat/<topic>/STATUS10` (a `FullTopic` szerint, alap: `%prefix%/%topic%/`), az `ENERGY.Power` mező: egyfázisúnál szám vagy a `channel` szerinti tömbelem, háromfázisúnál a tömb első három eleme. `tasmotaPollIntervalMs`-enként (alap: 10 s) `Status 10` parancs a `cmnd/<topic>/Status` topicra.

**Fázisátrendezés.** Háromfázisú mérőnél a `phaseMap` (pl. `[L2, L3, L1]`) adja meg, hogy a mérő 1–3. fázisa a házban melyik fázis; alapból L1, L2, L3. Központilag, a mért érték beérkezésekor alkalmazza, így minden háromfázisú mérőtípusra, az ábrára és az összesítésre is érvényes.

**Shelly Gen1 (MQTT).** A `<előtag>/relay/<n>/power` (relés eszközök) vagy `<előtag>/emeter/<n>/power` (EM, 3EM) topicon érkező számérték. A `topicPrefix` a teljes előtag (pl. `shellies/shelly-power-1`). Háromfázisú mérés csak emeterrel lehet: `emeter/0..2` = L1..L3. A Gen1 csak kb. 30 s-onként küld, ezért nála az elavulási idő alapból 90 s (mérőnként felülírható: `staleAfterMs`).

**Shelly Gen2+ (MQTT).** A mért komponens megadható: `switch:N`, `cover:N` és `pm1:N` esetén az `apower`, `em1:N` esetén az `act_power` mezőt olvassa; a 3EM-63T `em:0` komponenséből az `a/b/c_act_power` mezőket, monofázisú profilban az `em1:0..2` komponenseket L1..L3-ként. Adatforrások:

- `<előtag>/status/<komponens>`: teljes komponensállapot;
- `<előtag>/events/rpc`: `NotifyStatus` és `NotifyFullStatus` értesítések;
- időközönként `Shelly.GetStatus` kérés az `<előtag>/rpc` topicra; a válasz a `<clientId>/rpc` topicon jön. Így az az eszköz is mér, amelyen az állapotüzenetek ki vannak kapcsolva.

Egy eszköz több mérőként is felvehető (pl. a 2PM két kimenete két külön fogyasztó).

**Fronius (REST, Solar API v1).**

- Smart Meter: `GetMeterRealtimeData.cgi?Scope=System` → a `Body.Data.<deviceId>` bejegyzés `PowerReal_P_Phase_1..3` mezői (pozitív = vételezés, `Meter_Location_Current: 0` = betáplálási pont). Valódi GEN24 + Smart Meter TS 65A-3 válasszal ellenőrizve.
- Inverter: `GetPowerFlowRealtimeData.fcgi` → az inverter AC teljesítménye (`Inverters.<n>.P`), a napelem DC teljesítménye (`P_PV`), az akku teljesítménye (`P_Akku`) és töltöttsége (`SOC`).
- Az inverter csak összteljesítményt ad, ezért a fázisokra a `GetInverterRealtimeData.cgi?Scope=Device&DeviceId=<n>&DataCollection=3PInverterData` fázisonkénti U·I (`UAC_Lx` · `IAC_Lx`, `{Value, Unit}` alakban) arányában osztjuk szét; ha az nem érhető el, egyenlően. Valódi válasszal ellenőrizve.
- Minden HTTP lekérdezés időzítése a konfigurációból jön, eszközönként: `pollIntervalMs` a mérő, ill. az inverter teljesítményének lekérdezése (alap: 2 s), `phaseWeightsIntervalMs` az inverter fázisarányáé (alap: 20 s; 0 = nincs, egyenlő elosztás), `timeoutMs` egy kérés időkorlátja (alap: 1,5 s). Amíg egy kérés fut, a következő kimarad.

## Funkcionális követelmények

| Az. | Követelmény |
| --- | --- |
| E-01 | A backend induláskor beolvassa a konfigurációs fájlt (YAML). Hibás fájlnál nem indul el, és egyszerre kiírja az összes hibát (melyik mérő, melyik mező). |
| E-02 | A konfiguráció megadja az MQTT-brokert, a központi mérőt (legfeljebb egy; szigetüzemben elhagyható), az áramforrásokat (0..n) és a fogyasztókat (0..n). Mérőnként: azonosító, név, típus, fázisszám (1 vagy 3), egyfázisúnál a fázis (L1/L2/L3), háromfázisúnál opcionálisan a fázisátrendezés (`phaseMap`), valamint a típus saját adatai (Shelly: topic-előtag, komponens; Fronius: cím, eszközazonosító, lekérdezési időköz). |
| E-03 | Az MQTT-kapcsolat adatai környezeti változóval felülírhatók (`MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_PASSWORD_FILE`). |
| E-04 | A backend egyetlen MQTT-kapcsolaton figyeli a Shelly mérőket, megszakadás után magától újracsatlakozik. |
| E-05 | A backend REST-en, a konfigurációban eszközönként megadott időközönként lekérdezi a Fronius eszközöket; a sikertelen lekérdezést naplózza (ismétlődő hibát csak egyszer), és tovább próbálkozik. |
| E-06 | Ha egy mérőtől `staleAfterMs` ideig (alap: 30 s, Gen1-nél 90 s, mérőnként felülírható) nem jön adat, elérhetetlennek számít, és 0 W-tal szerepel a mérlegben. A felület jelzi. |
| E-07 | A backend a `/ws` WebSocket végponton csatlakozáskor azonnal, majd `publishIntervalMs`-enként (alap: 1 s) küldi a pillanatképet: minden mérő fázisonkénti és összteljesítménye, elérhetősége, a ház fogyasztása, a nem mért rész, az inverter napelem- és akkuadatai, az MQTT-kapcsolat állapota. |
| E-08 | Ugyanez a pillanatkép REST-en is lekérhető (`GET /api/snapshot`); állapotjelzés: `GET /api/health`. |
| E-09 | A frontend egy oldalon sematikus ábrát mutat: hálózat → főmérő → elosztó gyűjtősín; a sínre felülről az áramforrások (akkuval, ha van), alulról a fogyasztók és az „Egyéb (nem mért)” csatlakozik. |
| E-10 | A vezetékeken animáció mutatja az energia irányát; a sebesség a teljesítménnyel nő, 0 W-nál nincs mozgás. A vezeték mellett a teljesítmény látszik. A gyűjtősín szakaszain is a valós irány látszik (pl. betáplálásnál a hálózat felé). |
| E-11 | A nézet egy kapcsolóval vált „Energiamérleg” és „3 fázis” között. Az energiamérleg nézetben a fázisok összege látszik egy vezetéken. Háromfázisú nézetben a sín és a háromfázisú mérők vezetéke három külön, fázisszínnel jelölt vonal; az egyfázisú fogyasztó a saját fázisa vonalára csatlakozik. A választás böngészőben megmarad. |
| E-11a | A főmérő dobozában – ha van ilyen – külön sor mutatja az összesített vételezést (a vételező fázisok összege) és az összesített betáplálást (a betápláló fázisok összege), mellettük nyíl jelzi az irányt (→ hálózatból a ház felé, ← a házból a hálózat felé). Mindkét nézetben látszik. |
| E-11b | Minden mérőhöz megadható egyedi ikon (`icon`): beépített név (klíma, hőszivattyú, mosógép, mosogatógép, szárítógép, hűtő, lámpa, autótöltő, bojler, főzőlap, sütő, TV, számítógép, router, ventilátor, medence, dugalj) vagy bármely Bootstrap Icons ikon `bi-` előtaggal. Érvénytelen névnél a backend nem indul el, és felsorolja a lehetőségeket. |
| E-11c | Mobilon (az ábra szélessége 640 px alatt) függőleges elrendezés: felül a hálózat és a főmérő, alattuk a bal szélen függőleges gyűjtősín (3 fázis nézetben három vonal), róla jobbra egymás alatt az inverter (alatta behúzva a napelem és az akku), a fogyasztók és a nem mért rész kompakt sorokban (ikon, név, fázisjel, jobbra az érték, alatta a részletek). Az áramlás, a nézetváltó és az időszakos összesítés ugyanúgy működik; vízszintes görgetés nincs. |
| E-12 | A fejlécben összesítő látszik: hálózat (vételezés/betáplálás), termelés, ház fogyasztása, nem mért fogyasztás, valamint a backend és az MQTT kapcsolat állapota. A WebSocket megszakadása után a frontend magától újracsatlakozik. |
| E-13 | Fejlesztéshez egy mock szkript indítható, amely beépített MQTT brokert és ál-Fronius REST szervert futtat változó értékekkel, így az egész valódi eszköz nélkül kipróbálható. |

## Szigetüzem

| Az. | Követelmény |
| --- | --- |
| E-22 | Hálózat nélküli (szigetüzemű) rendszernél a `grid` elhagyható; ilyenkor legalább egy áramforrás kell, különben a backend hibával nem indul. A ház fogyasztása a források összege, az „Egyéb (nem mért)” ebből és a mért fogyasztókból számolódik; a pillanatképben a `grid` értéke `null`. |
| E-23 | Az ábrán (asztali és mobil nézetben is) a hálózat és a főmérő helyén egy „Szigetüzem” jelzés áll, a sínt az inverter táplálja; a „Hálózat” összesítő kártya „Szigetüzem” feliratot mutat. Az energiaösszesítésben nincs hálózati sor, a ház és az egyéb rész a források alapján számolódik. |

## Energiaösszesítés

A backend a pillanatképekből számolja az energiát (W × idő → Wh), és óránkénti bontásban, helyi SQLite adatbázisban tárolja. A mérők saját energiaszámlálóit nem használja, mert a fázisonkénti betáplálást és vételezést, valamint az energiamérleget csak így lehet egységesen előállítani.

**Mit tárol (óránként, Wh-ban):**

| Csomópont | Tárolt értékek |
| --- | --- |
| Főmérő | fázisonként a vételezés és a betáplálás; energiamérleg szerint (a fázisok pillanatnyi összegéből) a vételezés és a betáplálás |
| Fogyasztók | fázisonként és összesen a fogyasztás |
| Inverter | fázisonként és összesen az AC termelés (és az esetleges fogyasztás) |
| Napelem | termelés (DC) |
| Akkumulátor | kisütés és töltés |
| Ház, egyéb (nem mért) | fázisonként és összesen a fogyasztás (számolt) |

**Számítás.** `sampleIntervalMs`-enként (alap: 1 s) a pillanatkép teljesítményét szorozza az eltelt idővel. Csak az elérhető (`online`) mérő számít. Ha két minta között `sampleIntervalMs` tízszeresénél (legalább 10 s-nál) több idő telt el (pl. a backend állt), azt az időt kihagyja. A ház és az egyéb rész csak akkor számít, ha a főmérő és minden forrás elérhető. A memóriában gyűjtött értékek `flushIntervalMs`-enként (alap: 60 s) és leálláskor kerülnek az adatbázisba; a lekérdezés a még ki nem írt értékeket is tartalmazza.

**Időszakok.** Az aktuális óra, nap, hét (hétfőtől), hónap és év, az időszak elejétől mostanáig, a beállított időzónában (alap: a `TZ` változó, ennek hiányában a rendszeré). Az órák UTC-ben tárolódnak; ez egész órás eltérésű időzónákban (pl. Europe/Budapest) pontos.

| Az. | Követelmény |
| --- | --- |
| E-14 | A backend óránként, csomópontonként (és ahol értelmes, fázisonként) tárolja az energiát a fenti táblázat szerint, helyi SQLite adatbázisban (`DATA_DIR`, alap: `./data`). |
| E-15 | `GET /api/energy?period=hour\|day\|week\|month\|year` az aktuális időszak összesítését adja csomópontonként. |
| E-16 | A frontend az ábra fölött választót mutat: Pillanatnyi, Óra, Nap, Hét, Hónap, Év. A Pillanatnyi a mostani élő nézet. A többinél minden doboz, vezetékfelirat és összesítő kártya a kiválasztott időszak energiáját mutatja (Wh, kWh), animáció nélkül, 10 s-onként frissítve. |
| E-17 | Összesítő nézetben a főmérő energiamérleg nézetben az energiamérleg szerinti, 3 fázis nézetben a fázisonkénti vételezés- és betáplálás-összeget mutatja, nyíllal. Az akkumulátornál a töltés és a kisütés külön látszik. |

## Jelszóvédelem

| Az. | Követelmény |
| --- | --- |
| E-18 | Opcionális jelszóvédelem: ha a konfigurációban (`auth.passwordHash` vagy `auth.password`) vagy környezeti változóban (`AUTH_PASSWORD_HASH`, `AUTH_PASSWORD`) van jelszó, az adatok (REST, WebSocket) csak belépés után érhetők el. A `/api/health` és a `/api/auth/*` nyitott. A jelszó scrypt hash-ként tárolható (`npm run hash-password`). |
| E-19 | Belépés: aláírt (HMAC-SHA256), lejáró munkamenet-süti (HttpOnly, SameSite=Strict, HTTPS mögött Secure), alapból 30 napig. Kijelentkezés törli a sütit. Jelszócsere minden munkamenetet érvénytelenít; `sessionSecret` nélkül az újraindítás is. A belépés nélküli WebSocketet a szerver 4401-es kóddal zárja. |
| E-20 | Ugyanarról az IP-ről 15 percen belül 10 hibás próbálkozás után a belépés a lejáratig 429-cel elutasítva. Ingress mögött a kliens IP-je az `X-Forwarded-For` fejlécből jön (csak magánhálózati proxyknak hisz). |
| E-21 | A frontend belépőoldalt mutat, ha kell; lejárt munkamenetnél (401, 4401) visszavált rá. Bekapcsolt védelemnél kijelentkezés gomb látszik. |

## Nem funkcionális követelmények

| Az. | Követelmény |
| --- | --- |
| EN-01 | A mért érték változásától a felületig legfeljebb `publishIntervalMs` + 200 ms telik el (Fronius esetén + a lekérdezési időköz). |
| EN-02 | Legalább 50 mérő egy ábrán. Ha a fogyasztók nem férnek ki egy sorban, egyenletesen több sorba törnek: a főmérő utáni bal oldali függőleges gerincvezetékről minden sor saját sínt kap (3 fázis nézetben a gerinc is három, egymásba ágyazott vonal). A gerinc és a sínek szakaszain az ott ténylegesen folyó teljesítmény (az alatta, illetve tőle jobbra lévő elemek együttes igénye) látszik. Ha a források sora sem fér ki, az ábra vízszintesen görgethető. |
| EN-03 | Egy paranccsal indul Dockerben; a backend szolgálja ki a frontendet is (alap port: 3100). A kép amd64-re és arm64-re (Raspberry Pi) is elkészül (`--platform=$BUILDPLATFORM` fordítás, GitHub Actions → GHCR). Kubernetesre kész kustomize-manifestek: géphez kötött helyi kötet (PV + PVC, a Deployment is ugyanahhoz a géphez kötve), ConfigMap a konfigurációból, Secret a jelszóhoz, 1 példány `Recreate` stratégiával. |
| EN-04 | Új mérőtípus új feldolgozóval vehető fel, a mérleg és a felület módosítása nélkül. |
| EN-05 | Tesztek: egységtesztek a feldolgozókra (Shelly, Fronius), a konfiguráció ellenőrzésére és a mérlegre; e2e teszt memóriabeli brokerrel és ál-Fronius szerverrel. |

## Konfiguráció (minta)

```yaml
mqtt:
  url: mqtt://localhost:1883
  clientId: energy-monitor
publishIntervalMs: 1000
staleAfterMs: 30000
shellyPollIntervalMs: 15000   # 0 = nincs lekérdezés

grid:
  id: main
  name: Főmérő
  type: fronius-meter
  phases: 3
  host: http://192.168.1.101
  deviceId: 0
  pollIntervalMs: 2000

sources:
  - id: inverter
    name: Fronius Symo GEN24
    type: fronius-gen24
    phases: 3
    host: http://192.168.1.101
    deviceId: 1
    pollIntervalMs: 2000          # teljesítmény, akku
    phaseWeightsIntervalMs: 20000 # fázisarány; 0 = egyenlő elosztás

consumers:
  - id: boiler
    name: Bojler
    type: shelly-gen2
    phases: 1
    phase: L1
    topicPrefix: shelly1pmg3-a8032abe54dc
    component: switch:0
  - id: heatpump
    name: Hőszivattyú
    type: shelly-3em-gen3
    phases: 3
    topicPrefix: shelly3em63g3-a0b1c2d3e4f6
```

## Döntések

- **Hely.** Ebben a tárolóban, az `energy-monitor/` mappában (`shared`, `backend`, `frontend` workspace-ek, saját Docker-kép). A commitok hatóköre: `energy`.
- **Fronius minta.** A Smart Meter és a `3PInverterData` válasza valódi eszközről ellenőrizve. A `GetPowerFlowRealtimeData` a dokumentáció szerint feldolgozva; egy valódi válasz még jól jönne az ellenőrzéshez.
- **Akkumulátor.** Ha az inverter jelent akkuadatot (`P_Akku`, `SOC`), külön csomópontként jelenik meg az inverter mellett, töltés/kisütés iránnyal és töltöttséggel.
- **Szigetüzem.** 2026-12-25: a `grid` opcionális; teljes konfigurációs referencia: energiamonitor-konfiguracio.md.
- **Jelszóvédelem és Kubernetes.** 2026-12-23: egyetlen jelszó, munkamenet-süti; a kép a buildben készül, nem induláskor a fürtben.
- **Energiatárolás.** SQLite (`better-sqlite3`, mint a szimulátorban); InfluxDB később, ha kell.
- **Tasmota és fázisátrendezés.** 2026-12-23: `tasmota` típus és `phaseMap`.
- **Shelly Gen1.** 2026-12-23: felvéve `shelly-gen1` típusként (relé és emeter).
- **Áramforrások.** Egyelőre csak Fronius GEN24 inverter vehető fel forrásként; más forrás (pl. Shelly-vel mért erkélyes napelem) később.
- **Negatív „egyéb”.** Fázisonként 0-ra vágjuk.
