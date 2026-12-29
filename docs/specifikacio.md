# IoT szimulátor – specifikáció

Állapot: 2026-11-14

## Cél és hatókör

A szimulátor valódi hardver nélkül állít elő Shelly és Tasmota eszközöket egy MQTT brokeren: a beállított virtuális eszközök ugyanazokat az üzeneteket küldik és fogadják, mint a fizikai eszközök. A cél, hogy az eszközökre épülő rendszerek (okosotthon-vezérlő, saját backend, integrációs tesztek) hardver nélkül fejleszthetők és tesztelhetők legyenek.

A felhasználó egy webes felületen veszi fel az eszközöket, kapcsolja a reléket, és kézzel adja meg a mért értékeket (fogyasztás, hőmérséklet).

**A hatókör része**

- Csatlakozás egy meglévő MQTT brokerhez egyetlen közös kapcsolaton (a szimulátor nem tartalmaz brokert).
- Shelly 1PM és Shelly 2PM szimulációja Gen2 (Plus), Gen3 és Gen4 változatban, opcionális Add-onnal: kapcsoló, fogyasztásmérés, az Add-onon hőmérés.
- Shelly 3EM-63T Gen3 háromfázisú energiamérő szimulációja (triphase vagy monophase profil), fázisonként előjeles teljesítménnyel és külön vételezett, illetve visszatáplált energiával.
- Tasmota eszköz szimulációja: kapcsoló, fogyasztásmérés, DS18B20 hőmérők, eszközönként bekapcsolható Tasmota discovery.
- Fronius GEN24 inverter (Symo háromfázisú, Primo egyfázisú) szimulációja opcionális akkumulátorral és Smart Meterrel; ez nem MQTT-n, hanem a Fronius Solar API-n (HTTP, JSON) érhető el, a szimulátor saját portján.
- Webes kezelőfelület az eszközök felvételéhez és vezérléséhez.

**Nem része a hatókörnek**

- Shelly Gen1 eszközök (eltérő MQTT-protokoll).
- Az eszközök HTTP API-ja (a Fronius Solar API kivételével), webes felülete, WebSocket- és Bluetooth-csatornája, a Gen4 Matter- és Zigbee-felülete.
- A 2PM redőny (cover) üzemmódja, bemenetek (input), szkriptek, ütemezések, OTA-frissítés.
- Az Add-on hőmérőn kívüli perifériái (páratartalom, analóg és digitális bemenet).
- Tasmota szabályok (rules), időzítők és a kapcsolón, fogyasztásmérőn, DS18B20 hőmérőn kívüli szenzorok.
- Felhasználókezelés és jogosultságok: az eszköz egyfelhasználós fejlesztői segédprogram.

## Támogatott eszközök

A Shelly 1PM és 2PM három generációja (Gen2, Gen3, Gen4) és a Tasmota vehető fel; az Add-on nem önálló eszköz, hanem egy Shelly gazdaeszköz bővítése. A három Shelly-generáció MQTT-felülete azonos (Gen2+ API), csak az eszközazonosító és a modellkód tér el.

| Típus | Generáció | Kapcsoló | Fogyasztásmérés | Hőmérő | Megjegyzés |
| --- | --- | --- | --- | --- | --- |
| Shelly 1PM | Gen2 (Plus), Gen3, Gen4 | 1 db (`switch:0`) | kapcsolónként | Add-onnal | Azonosító: `shellyplus1pm-<mac>`, `shelly1pmg3-<mac>`, `shelly1pmg4-<mac>` |
| Shelly 2PM | Gen2 (Plus), Gen3, Gen4 | 2 db (`switch:0`, `switch:1`) | kapcsolónként külön | Add-onnal | Azonosító: `shellyplus2pm-<mac>`, `shelly2pmg3-<mac>`, `shelly2pmg4-<mac>`; csak kapcsoló (switch) profil |
| Shelly 3EM-63T Gen3 | csak Gen3 | – | 3 csatorna (A, B, C fázis), előjeles | – | Azonosító: `shelly3em63g3-<mac>`; triphase profilban `em:0` és `emdata:0`, monophase profilban `em1:0–2` és `em1data:0–2`; Add-on nem köthető rá. A 3EM-63W ugyanez az elektronika |
| Shelly Add-on | a gazdaeszközé | – | – | 1–5 db DS18B20 (`temperature:100`–`104`) | Bármelyik fenti Shelly eszközön bekapcsolható opció |
| Fronius GEN24 (+ Smart Meter) | – | – | Smart Meter: fázisonként előjeles (1 vagy 3 fázis) | – | Solar API: `/api/fronius/<azonosító>/solar_api/v1/…`; inverter: napelem, akku (+ kisütés, − töltés), töltöttség, fázisfeszültségek |
| Tasmota | – | 1–8 db (`POWER`, ill. `POWER1`…`POWERn`) | eszközszinten egy `ENERGY` blokk | 0–8 db DS18B20 | A topic szabadon megadható; a discovery eszközönként bekapcsolható |

Az Add-on hőmérőinek számozása a valós eszközt követi: [legfeljebb 5 DS18B20 köthető rá](https://www.shelly.com/de/products/shelly-plus-add-on), az első szonda a 100-as komponensazonosítót kapja, a következő a 101-est ([TapHome leírás](https://taphome.com/en/compatibility/shelly-sensor-add-on/)).

## Funkcionális követelmények

A követelmények azonosítója a technikai specifikációban és a tesztekben hivatkozási alap. Prioritás: K = kötelező az első verzióban, O = opcionális.

### MQTT kapcsolat

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-01 | A broker címe, portja, felhasználóneve, jelszava és a TLS használata környezeti változókból vagy a felületen állítható be, és újraindítás után megmarad. Ha környezeti változó adja meg, a felületen csak olvasható. | K |
| F-02 | A szimulátor egyetlen közös MQTT-kapcsolaton szolgálja ki az összes eszközt; a vezérlő-, állapot- és telemetriatopicokon a valós eszköznek megfelelő üzenetek közlekednek. | K |
| F-03 | Az eszköz indításkor az elérhetőségi topicján jelzi, hogy elérhető; lekapcsoláskor, törléskor és a szimulátor leállításakor a szimulátor maga teszi közzé a nem elérhető üzenetet, a valós eszköz végakarat-üzenetével (LWT) azonos tartalommal. | K |
| F-04 | A kapcsolat megszakadása után a szimulátor automatikusan újracsatlakozik, és minden aktív eszköz újra közzéteszi az állapotát. | K |
| F-05 | A felület mutatja a brokerkapcsolat állapotát és azt, hogy az egyes eszközök aktívak-e. | K |

### Eszközkezelés

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-10 | Új eszköz vehető fel: típus, Shelly esetén generáció (Gen2, Gen3, Gen4), megjelenített név, eszközazonosító (MAC-ből generálható), topic-előtag, ill. Tasmota topic. | K |
| F-11 | Shelly eszközön bekapcsolható az Add-on, és megadható a hőmérők száma (1–5). | K |
| F-12 | Tasmota eszközön megadható a relék száma, a DS18B20 hőmérők száma (0–8), és hogy van-e fogyasztásmérő. | K |
| F-13 | Az eszköz szerkeszthető és törölhető; törléskor az eszköz nem elérhetőként jelenti magát. | K |
| F-14 | Az eszköz a felületről le- és visszakapcsolható (kiesés szimulációja): lekapcsolva nem elérhetőként jelenti magát, és nem küld, nem fogad üzenetet. | K |
| F-15 | Az eszközök és utolsó állapotuk helyi SQLite adatbázisban tárolódnak, és újraindítás után megmaradnak. | K |
| F-16 | Egyfázisú eszköznél (Shelly 1PM és 2PM, Tasmota, egyfázisú Fronius Primo) megadható, hogy a ház melyik fázisára (L1, L2, L3) kötött; alapértéke L1, az eszközzel együtt mentődik, és a JSON exportba is bekerül. Az energiamonitor-konfiguráció ezt veszi alapértelmezett fázisnak, a felületen mérőnként felülírható. Háromfázisú eszköznél (Shelly 3EM-63, Fronius Symo) nincs fázis; megadni hiba. | K |
| F-17 | Tasmota eszközön eszközönként bekapcsolható a Tasmota discovery: az eszköz megőrzött felfedezési üzenetet tesz közzé, amelyből a Home Assistant Tasmota integrációja magától felveszi; kikapcsoláskor és törléskor az üzenet törlődik. | K |

### Kapcsoló

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-20 | A kapcsoló a felületről ki-be kapcsolható; az állapotváltásról az eszköz azonnal üzenetet küld, mintha a fizikai gombot nyomták volna meg. | K |
| F-21 | A kapcsoló MQTT-n érkező parancsra is kapcsol (be, ki, átváltás), és a valós eszköznek megfelelő választ és állapotüzenetet küldi. | K |
| F-22 | Az állapot MQTT-n lekérdezhető (Shelly: RPC és `status_update`; Tasmota: üres `POWER` parancs). | K |
| F-23 | Az MQTT-n érkezett kapcsolás a felületen frissítés nélkül, 1 másodpercen belül megjelenik. | K |
| F-24 | Shelly időzített visszakapcsolás: a `Switch.Set` `toggle_after` paramétere, ill. a parancstopic `on,<mp>` és `off,<mp>` formája a megadott másodperc után visszaváltja a kimenetet. A futó időzítő az állapotüzenetekben látszik; bármely más kapcsolás megszakítja. | O |

### Fogyasztásmérő

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-30 | A felhasználó megadja a terhelés teljesítményét (W) és a feszültséget (V); az áramerősség ezekből számolódik, de kézzel felülírható. Teljesítménytényező és frekvencia is megadható. | K |
| F-31 | Kikapcsolt kapcsolónál a jelentett teljesítmény és áramerősség 0, a beállított terhelés megmarad a következő bekapcsolásig. | K |
| F-32 | Az energiaszámláló a jelentett teljesítményből időarányosan növekszik (Shelly: Wh, Tasmota: kWh). | K |
| F-33 | Az energiaszámláló kézzel beállítható és nullázható. | K |
| F-34 | A mért értékek változáskor azonnal, ezen felül az eszközre jellemző időközönként is elküldésre kerülnek (Shelly: percenként, Tasmota: `TelePeriod`). | K |

### Háromfázisú energiamérő (Shelly 3EM-63T Gen3)

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-35 | Shelly 3EM-63T Gen3 vehető fel (csak Gen3); felvételkor és szerkesztéskor választható a mérőprofil: háromfázisú (`triphase`, alapértelmezett) vagy három független egyfázisú csatorna (`monophase`). A profil váltásakor az eszköz újraindul, ahogy a valós eszköz is. Kapcsolója és Add-on csatlakozója nincs. | K |
| F-36 | Fázisonként (csatornánként) megadható az előjeles hatásos teljesítmény (W; + vételezés, − visszatáplálás, ±20 000 W), a feszültség (V), a teljesítménytényező (0–1) és a frekvencia; az áramerősség és a látszólagos teljesítmény ezekből számolódik, az áram kézzel felülírható. Visszatáplálásnál a jelentett teljesítménytényező negatív. | K |
| F-37 | A vételezett és a visszatáplált energia külön számlálón, a teljesítmény előjele szerint, időarányosan nő; mindkettő kézzel beállítható és nullázható (felületről és `EMData.ResetCounters` / `EM1Data.ResetCounters` RPC-vel). | K |
| F-38 | Változáskor az eszköz `NotifyStatus` értesítést és `status/em:0` (ill. `status/em1:N`) állapotüzenetet küld; a számlálók (`emdata:0`, ill. `em1data:N`) percenként jelentődnek. Az értékek lekérdezhetők `EM.GetStatus`, `EMData.GetStatus`, `EM1.GetStatus`, `EM1Data.GetStatus` és `Shelly.GetStatus` RPC-vel. | K |
| F-39 | A felület a 3EM-63 részletező oldalán fázisonként táblázatban mutatja és szerkeszti az értékeket (előjelváltó gombbal), összesítő sorral; az eszközlista kártyáján fázisonkénti és összteljesítmény látszik. | K |

### Fronius GEN24 inverter és Smart Meter (HTTP)

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-44 | Fronius GEN24 inverter vehető fel: azonosító (útvonal-előtag, kisbetű, szám, kötőjel; alapból `gen24-<6 hex jegy>`), fázisszám (Symo: 3, Primo: 1), van-e akkumulátor és Smart Meter, valamint az inverter és a mérő Solar API-beli azonosítója (alap: 1 és 0, nem egyezhetnek). Az azonosító felvétel után nem változik, a többi beállítás igen. | K |
| F-45 | Az eszköz a Fronius Solar API v1-et szolgálja ki a szimulátor portján, eszközönként külön előtaggal: `http://<szimulátor>:3000/api/fronius/<azonosító>/solar_api/v1/…`; a valós inverter címe helyett ezt az előtagot kell megadni (pl. az energiamonitor `host` beállításában). Végpontok: `GetPowerFlowRealtimeData.fcgi`, `GetMeterRealtimeData.cgi` (`Scope=System` és `Scope=Device&DeviceId=N`), `GetInverterRealtimeData.cgi` (`CommonInverterData`, háromfázisúnál `3PInverterData`), valamint `/solar_api/GetAPIVersion.cgi`. A paraméternevek kis- és nagybetűtől függetlenek. | K |
| F-46 | A válaszok mezőkészlete és szerkezete a valós Symo GEN24 és Smart Meter TS 65A-3 válaszait követi (`Body.Data`, `Head.RequestArguments`, `Head.Status`, `Head.Timestamp`); hibás vagy hiányzó paraméterre `Head.Status.Code = 255`, ismeretlen végpontra és eszközre HTTP 404, lekapcsolt eszközre HTTP 503. Az eszköz a brokerkapcsolattól függetlenül elérhető. | K |
| F-47 | Az inverteren megadható a napelemes termelés (W), az akkuteljesítmény (W; + kisütés, − töltés), a töltöttség (%), a fázisfeszültségek és a leadott energia számlálója (E_Total). Az AC teljesítmény a napelem és az akku összege (veszteség nélkül); a számláló csak termeléskor nő. A Smart Meter fázisai a 3EM-63 csatornáihoz hasonlóan állíthatók (előjeles teljesítmény, feszültség, cos φ, vételezett és visszatáplált energia). | K |
| F-48 | A felület a Fronius részletező oldalán mutatja a számolt AC-, hálózati és fogyasztási teljesítményt; a Solar API végpontjait a topicok helyén listázza, és a kiszolgált kéréseket a válasszal együtt az üzenetnaplóba írja. | K |

### Hőmérő (Shelly Add-on és Tasmota DS18B20)

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-40 | Minden hőmérő értéke °C-ban megadható (−55 … +125 °C, 0,1 °C lépésköz); a °F érték számolt. | K |
| F-41 | Értékváltozáskor a Shelly eszköz állapotüzenetet küld az adott `temperature:<id>` komponensről, a Tasmota eszköz `SENSOR` telemetriát a `DS18B20` blokkal. | K |
| F-42 | A hőmérő értéke MQTT-n lekérdezhető (Shelly: `Temperature.GetStatus`; Tasmota: `STATUS 10`). | K |
| F-43 | Szenzorhiba szimulálható: az érték `null`, a hiba `read`. | O |

### Üzenetnapló

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-50 | Eszközönként látható az utolsó 200 küldött és fogadott MQTT-üzenet (idő, irány, topic, tartalom). | O |

### Konfiguráció, import és export

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-60 | Az MQTT-kapcsolat és az alkalmazás alapbeállításai (port, adatkönyvtár, naplószint) környezeti változókból megadhatók. | K |
| F-61 | Indításkor az eszközlista külső JSON fájlból importálható; a fájl útvonala és az import módja környezeti változó. | K |
| F-62 | Az import három módot ismer: csak üres adatbázisba tölt, összefésül a meglévő eszközökkel, vagy teljesen lecseréli az eszközlistát. | K |
| F-63 | A teljes konfiguráció a felületről JSON fájlba exportálható, választhatóan a pillanatnyi állapottal együtt; az exportált fájl változtatás nélkül visszatölthető. A broker jelszava nem kerül bele. | K |
| F-64 | JSON fájl a felületről is importálható összefésüléssel vagy cserével; a felület az írás előtt megmutatja, mely eszközök jönnek létre, frissülnek, törlődnek és maradnak változatlanok, és csak megerősítés után ír. A csak üres adatbázisba töltés az indításkori import módja. | K |
| F-65 | Hibás fájl esetén semmi nem változik, és a hibaüzenet megnevezi a hibás eszközt és mezőt. | K |

### Home Assistant konfiguráció

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-70 | A felület a felvett eszközökből Home Assistant MQTT-konfigurációt generál (`configuration.yaml`-ba másolható `mqtt:` blokk): kapcsolónként egy `switch`, mért értékenként és hőmérőnként egy `sensor` entitás, eszközönként csoportosítva, elérhetőséggel. | K |
| F-71 | A konfigurációba kerülő eszközök kiválaszthatók; az eredmény előnézetben látszik, vágólapra másolható és fájlként letölthető. | K |
| F-72 | A discoveryvel felvett Tasmota eszközök alapból kimaradnak, mert a Home Assistant már felismeri őket; kérésre bekerülnek. A generátor figyelmeztet, ha egy eszköz beállítása miatt az entitás nem kap állapotot (például kikapcsolt Shelly-értesítések). | K |
| F-73 | A felület a konfiguráció mellé `docker-compose.yml`-t is generál egy Home Assistanttel, valamint a beállítások szerint Mosquitto MQTT-brokerrel, Node-RED-del és magával a szimulátorral (F-76–F-81). A Home Assistant a generált konfigurációt egy rögzített útvonalról tölti be; a fájlok mentése a felhasználó dolga, a felület megmondja, melyiket hová kell menteni. | K |
| F-74 | A compose a Home Assistant és a broker portját környezeti változóval felülírhatóvá teszi, hogy ne ütközzön a szimulátor saját brokerével. A Home Assistant MQTT-integrációját egyszer a felületén kell felvenni (a generált brokernél `mosquitto`, jelszavas védelemnél a megadott felhasználóval), mert a brokerkapcsolat YAML-ből nem állítható be; a compose fejléce ezt lépésenként leírja. | K |
| F-75 | A compose minden adatot a mellette lévő mappákba ment (Home Assistant konfiguráció, beállítások, integrációk, előzmények; a broker konfigurációja és üzenetei), hogy a konténer újralétrehozása után is megmaradjon, és a fájlrendszerből elérhető legyen. A Home Assistant és a Node-RED kezdő fájljait első induláskor létrehozza, de a meglévőket nem írja felül. A Mosquitto konfigurációja és jelszófájlja a compose beállításait követi, ezért azokat minden indításkor újraírja. | K |
| F-76 | A compose generálása előtt a felületen beállítható, hogy legyen-e benne Mosquitto broker (alapból igen). Ha nincs, a felület bekéri a használandó broker címét és portját, valamint opcionálisan a felhasználónevet és a jelszót; a mezők a szimulátor brokerbeállításából töltődnek elő, jelszó nélkül. Ezt a brokert használja a Node-RED, és ehhez kell felvenni a Home Assistant MQTT-integrációját. | K |
| F-77 | Generált Mosquittónál beállítható a jelszavas védelem (alapból ki). Bekapcsolva kötelező a felhasználónév és a jelszó; a broker ekkor névtelen kapcsolódást nem enged, a jelszó csak kódolt (hash) formában kerül a broker jelszófájljába. A compose fejléce és a felület jelzi, hogy ugyanezt a felhasználót a szimulátor brokerbeállításában és a Home Assistant MQTT-integrációjában is meg kell adni. | K |
| F-78 | Beállítható, hogy a compose Node-RED-et is indítson (alapból nem). Bekapcsolva a Node-RED első indulás után azonnal kapcsolódik a brokerhez: a broker címe, portja, felhasználóneve és jelszava előre be van állítva egy MQTT broker konfigurációs csomópontban, és egy példafolyam a szimulátor üzeneteit a hibakeresési panelre írja. A Node-RED adatai is a compose melletti mappába kerülnek (F-75). | K |
| F-79 | A megadott jelszót a szimulátor nem tárolja és nem naplózza; a felület kérés törzsében küldi, nem URL-ben. A felület figyelmeztet, hogy a generált `docker-compose.yml` a jelszót olvasható formában tartalmazza, ezért bizalmasan kell kezelni. | K |
| F-80 | A beállítások változására az előnézet frissül; a letöltött és a vágólapra másolt compose mindig az aktuális beállításokat tartalmazza. Hiányzó kötelező mező (pl. jelszavas védelemnél a jelszó) esetén a letöltés és a másolás tiltva van, és a mező mellett hibaüzenet jelenik meg. | K |
| F-81 | Beállítható, hogy a compose a szimulátort is indítsa (alapból nem). A szimulátor képét nem építi: feltételezi, hogy az már megvan a gépen; a kép neve a felületen megadható (alapértéke `iot-device-simulator:latest`), és a compose nem próbálja letölteni. A szimulátor automatikusan a compose brokeréhez kapcsolódik (a generált Mosquittóhoz, jelszavas védelemnél a megadott felhasználóval, vagy a megadott külső brokerhez), a felülete a 3000-es porton érhető el, az adatai a compose melletti mappába kerülnek (F-75). Választható, hogy első induláskor a mostani eszközlistát töltse be; ekkor a felület megmondja, hová kell menteni az exportált JSON fájlt. | K |
| F-82 | A szimulátor saját `docker-compose.yml`-je és a README a képet `iot-device-simulator:latest` néven építi, hogy a generált compose által feltételezett kép a szokásos építés után rendelkezésre álljon. | K |

### Kapcsolócsoportok

| Azonosító | Követelmény | Prioritás |
| --- | --- | --- |
| F-90 | A felhasználó kapcsolócsoportokat hozhat létre, listázhat, szerkeszthet és törölhet (törlés megerősítéssel). A csoport törlése az eszközöket és a kapcsolókat nem érinti. | K |
| F-91 | A csoport megnevezése kötelező, 1–255 karakter (a szélső szóközök nem számítanak). | K |
| F-92 | A csoportnak MQTT-csoportneve is van: legfeljebb 64 karakter, csak az angol ábécé betűi, számok és kötőjel. Ebből képződnek majd a csoport MQTT-topicjai. A név egyedi, a kis- és nagybetű nem számít. Ha a felhasználó üresen hagyja, a megnevezésből képződik (ékezetek nélkül, kisbetűvel, a többi karakter helyén kötőjel, pl. „Földszinti világítás” → `foldszinti-vilagitas`), foglalt név esetén sorszámmal (`-2`, `-3` …); a képzett nevet a felület a mező alatt előre mutatja. | K |
| F-93 | Egy csoportnak tetszőleges számú kapcsoló lehet tagja, bármely eszközről és bármely kimenetről; egy kapcsoló több csoportnak is tagja lehet. A tagok listájához kapcsoló hozzáadható és onnan eltávolítható; egy kapcsoló egy csoportban csak egyszer szerepelhet. | K |
| F-94 | Ha egy eszközt törölnek, vagy a relék számát úgy csökkentik, hogy egy tag kapcsolója megszűnik, a tagság automatikusan kikerül a csoportból; a csoport maga megmarad. | K |

### Energiamonitor-konfiguráció

| Az. | Követelmény | Prio |
| --- | --- | --- |
| F-83 | A felület a kiválasztott eszközökből a repó energiamonitorához (`energy-monitor/`) `energy.yaml` konfigurációt generál: a Fronius inverter forrás (`fronius-gen24`), a hálózati mérő a Fronius Smart Meter (`fronius-meter`), a 3EM-63 (`shelly-3em-gen3`) vagy egy mérős Tasmota, a többi mérő fogyasztó (Shelly kimenetenként `shelly-gen2` `switch:N` komponenssel, 3EM-63 háromfázisúként, Tasmota az `ENERGY` blokkal). | K |
| F-84 | A hálózati mérő választható (automatikusan az első Fronius Smart Meter, majd 3EM-63; vagy nincs, szigetüzem), az egyfázisú mérők fázisa (L1, L2, L3) mérőnként megadható; alapértéke az eszköznél elmentett fázis (F-16). A felület táblázatban mutatja a mérőket szerepükkel, típusukkal és fázisukkal; az előnézet másolható és fájlként letölthető, és a felület megmondja, hová kell menteni (`energy-monitor/config/energy.yaml`). | K |
| F-85 | A konfiguráció célja választható: a generált docker-compose-hoz (broker: `mosquitto:1883` vagy a megadott külső broker, Fronius: `http://simulator:3000`, ill. szimulátor nélkül `http://host.docker.internal:3000`), vagy önálló futtatáshoz (a szimulátor brokerbeállítása és címe). A broker jelszava nem kerül a fájlba; azt az energiamonitor `MQTT_PASSWORD` változója adja. | K |
| F-86 | A compose beállításai közt kérhető az energiamonitor (alapból nem). A képét nem építi és nem tölti le (alapértéke `energy-monitor:latest`, a felületen módosítható); a compose brokeréhez az `MQTT_URL` (és jelszavas védelemnél `MQTT_USERNAME`, `MQTT_PASSWORD`) változóval kapcsolódik, a konfigurációt az `energy-monitor/config` mappából csak olvasva tölti be, az energiaösszesítést az `energy-monitor/data` mappába írja, a felülete a 3100-as porton érhető el (`ENERGY_MONITOR_PORT`). | K |

## Felhasználói felület

A felület egyoldalas Angular alkalmazás Bootstrap stílussal, öt képernyővel. A nyelve magyar.

| Képernyő | Tartalom | Műveletek |
| --- | --- | --- |
| Eszközlista (kezdőlap) | Eszközönként egy kártya: név, típus, azonosító, kapcsolati állapot, kapcsolók, aktuális teljesítmény, hőmérsékletek. Fejlécben a broker állapota. | Kapcsoló átbillentése közvetlenül a kártyán; új eszköz; szűrés típusra és névre. |
| Eszköz részletei | Kapcsolónként egy blokk: állapot, terhelés (W), feszültség (V), áramerősség (A), energiaszámláló. Energiamérőnél (3EM-63, Fronius Smart Meter) fázisonként egy táblázatsor: előjeles teljesítmény, feszültség, cos φ, áram, vételezett és visszatáplált energia. Froniusnál inverterblokk (napelem, akku, töltöttség, feszültségek, számolt AC-, hálózati és fogyasztási teljesítmény), és a topicok helyén a Solar API végpontjai. Hőmérőnként egy beviteli mező és csúszka. Az eszköz MQTT topicjai. Üzenetnapló. | Kapcsolás; mért értékek megadása; számláló nullázása; lekapcsolás és visszakapcsolás; szerkesztés; törlés (megerősítéssel). |
| Csoportok | A kapcsolócsoportok listája: megnevezés, MQTT-csoportnév, a tagok száma és felsorolása (eszköz és kimenet). Alul középen az „Új csoport” gomb. A csoport űrlapján a megnevezés, az MQTT-csoportnév (üresen a képzett név előnézetével) és a tagok listája. | Új csoport; szerkesztés; törlés (megerősítéssel); kapcsoló hozzáadása legördülő listából és eltávolítása. |
| Home Assistant | A felvett eszközök listája jelölőnégyzetekkel. Három fül: a generált Home Assistant konfiguráció, a `docker-compose.yml` és az energiamonitor-konfiguráció előnézete, mindegyiken a mentés helyével. Az energiamonitor fülön a cél (compose vagy önálló), a hálózati mérő és mérőnként a fázis választható. A compose fülön a beállítások: Mosquitto (igen/nem), jelszavas védelem felhasználónévvel és jelszóval, külső broker címe, ha nincs Mosquitto, valamint Node-RED (igen/nem), a szimulátor (igen/nem, a kép nevével és a kezdő eszközlistával) és az energiamonitor (igen/nem, a kép nevével). Darabszámok és figyelmeztetések. | Eszközök kiválasztása; discoveryvel felvett Tasmota eszközök bevonása; a compose beállításai; másolás; letöltés. |
| Beállítások | Broker kapcsolati adatai, kapcsolati állapot és az utolsó hibaüzenet. | Mentés; kapcsolat tesztelése; konfiguráció exportálása és importálása JSON fájlból, előnézettel. |

Az új eszköz űrlapja a típus kiválasztása után csak az adott típusra érvényes mezőket mutatja, és előnézetben kiírja a létrejövő topicokat. A mért értékek beírása Enterre vagy a mező elhagyásakor lép érvénybe; érvénytelen értéknél a mező hibát jelez, és nem megy ki üzenet.

## Nem funkcionális követelmények

| Az. | Követelmény |
| --- | --- |
| N-01 | Hűség: a topicok és az üzenetek szerkezete egyezik a valós eszközökével, így a vezérlő oldalon nem kell külön beállítás a szimulált eszközhöz. |
| N-02 | Kapacitás: legalább 100 egyidejű szimulált eszköz egy fejlesztői gépen. |
| N-03 | Válaszidő: a felületi művelet és az MQTT-üzenet kiküldése között legfeljebb 200 ms telik el helyi brokerrel. |
| N-04 | Telepítés: saját Docker-kép és Docker Compose fájl előre beállított MQTT brokerrel; egy paranccsal indul, és a backend szolgálja ki a frontendet is. |
| N-05 | Bővíthetőség: új eszköztípus a meglévő kód módosítása nélkül, új eszközprofil hozzáadásával vehető fel. |
| N-06 | Biztonság: a felület hitelesítés nélküli, ezért csak megbízható hálózaton futtatható; a broker jelszavát az API nem adja vissza. |
| N-07 | Böngészők: az aktuális Chrome, Firefox és Edge; a felület tableten is használható. |

## Feltételezések és nyitott kérdések

Az alábbi döntéseket feltételezésként hoztam meg; bármelyik módosítható, mielőtt a fejlesztés elindul.

- [ ] **Shelly MQTT-beállítások.** Mindhárom csatorna alapból bekapcsolt (RPC-értesítések, általános állapotüzenetek, MQTT-vezérlés), eszközönként kikapcsolhatók. A valós eszközön az általános állapotüzenet alapból kikapcsolt.
- [ ] **Egy broker.** Minden eszköz ugyanazon a közös brokerkapcsolaton közlekedik. Kell-e eszközönként eltérő broker?
- [ ] **Automatikus értékgenerálás.** Az értékeket csak kézzel lehet megadni. Kell-e később időbeli forgatókönyv (pl. ingadozó fogyasztás, lassan változó hőmérséklet)?
- [ ] **Csoportok MQTT-n és exportban.** A csoportok egyelőre csak a szimulátorban élnek: MQTT-topicjuk még nincs (az MQTT-csoportnév ennek az előkészítése), és a JSON export sem tartalmazza őket. Mindkettő egy következő lépés.
- [ ] **Fronius részletek.** A Smart Meter meddő energiája (`EnergyReactive_*`) nem szimulált (0), az inverter veszteségmentes, a `3PInverterData` az AC teljesítményt egyenlően osztja a fázisokra, a `CommonInverterData` csak a fő mezőket adja, a `GetPowerFlowRealtimeData` a `E_Day` és `E_Year` mezőt `null`-lal. A Home Assistant Fronius integrációja csak címet fogad, útvonal-előtagot nem, ezért a szimulált Fronius oda nem köthető be.
- [ ] **3EM-63 `app` mezője.** A Shelly 3EM-63 Gen3 modellkódja (`S3EM-003CXCEU63`) és azonosítómintája (`shelly3em63g3-<mac>`) gyártói forrásból származik, a `Shelly.GetDeviceInfo` `app` mezője (`S3EM63G3`) a névmintából következtetett; valós eszközzel ellenőrizendő.
- [ ] **Gen3 és Gen4 azonosítók.** A 2PM Gen3 és az 1PM Gen4 azonosítója és modellkódja a többi eszköz névmintájából következtetett; valós eszközzel vagy a gyártói adatlappal ellenőrizendő.
