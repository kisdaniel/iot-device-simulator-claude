# Fossibot BLE → MQTT híd – specifikáció

Állapot: 2027-01-01

## Cél

Egy kis, önálló alkalmazás (`fossibot-bridge`), amely egy FOSSiBOT F2400 (és a BrightEMS appot használó rokon) hordozható akkumulátor adatait Bluetooth Low Energyn (BLE) kiolvassa, és MQTT-re teszi ki JSON-ban. Az energiamonitor (vagy bármely más rendszer) innen olvassa. A híd konténerben fut egy olyan gépen (pl. Raspberry Pi), amely a powerbox Bluetooth-hatótávolságán belül van.

```text
FOSSiBOT F2400 ──BLE (Modbus RTU)──► fossibot-bridge ──MQTT──► broker ──► energiamonitor
```

## Hatókör

**Része:** telemetria kiolvasása (be- és kimenő teljesítmény, töltöttség, hátralévő idő, AC feszültség és frekvencia, kimenetek állapota), MQTT-re küldés, újracsatlakozás, állapotjelzés (MQTT LWT és HTTP health), szimulált üzemmód tesztekhez, BLE-keresés a MAC-cím megtalálásához, konténer és Kubernetes-manifest.

**Nem része:** a powerbox vezérlése (kimenetek kapcsolása, töltési beállítások), a Wi-Fi/felhős kapcsolat, több powerbox egy példányban (több eszközhöz több példány fut).

## A BLE protokoll

A közösség által visszafejtett protokoll ([ceeah/fossibot_ble](https://github.com/ceeah/fossibot_ble) leírása alapján, saját megvalósítással):

- GATT-szolgáltatás `0000a002-0000-1000-8000-00805f9b34fb`; kérés: írás válasz nélkül a `0000c304-…` karakterisztikára; válasz: értesítés a `0000c305-…` karakterisztikán. Előbb fel kell iratkozni az értesítésre, csak utána kérdezni.
- Modbus RTU: eszközcím `0x11`, `0x04` (input regiszterek olvasása), 0-tól 85 regiszter: `11 04 00 00 00 55 A5 32`. A CRC-16 (Modbus) **big-endian** sorrendben van.
- Válasz: `[cím][funkció][bájtszám][regiszterek…][CRC]`, 85 regiszternél 175 bájt. Kis MTU-nál több értesítésben is érkezhet, ezért a híd összerakja a keretet, és csak hibátlan CRC-vel fogadja el.
- A powerbox magától is küld adatot (kb. percenként, és azonnal, ha változik valami). A híd csatlakozáskor, majd `pollIntervalMs`-enként maga is kérdez.
- Egyszerre csak egy BLE-kapcsolat lehet: amíg a híd csatlakozik, a gyári app Bluetooth-on nem éri el a powerboxot (Wi-Fi-n igen).

| Regiszter | Tartalom                                                                          | Skála           |
| --------- | --------------------------------------------------------------------------------- | --------------- |
| 4         | DC bemenet (napelem, autó), W                                                     | 1               |
| 6         | Teljes bemenet (AC + DC), W                                                       | 1               |
| 18 / 19   | AC kimenet feszültsége / frekvenciája                                             | 0,1 V / 0,1 Hz  |
| 21 / 22   | AC bemenet feszültsége / frekvenciája                                             | 0,1 V / 0,01 Hz |
| 39        | Teljes kimenet, W                                                                 | 1               |
| 41        | Kimenetek állapota (bitmaszk: 1 AC bemenet, 2 AC kimenet, 9 USB, 10 DC, 12 lámpa) |                 |
| 56        | Töltöttség                                                                        | 0,1 %           |
| 59        | Hátralévő idő (kisütésnél), perc                                                  | 1               |

Számolt értékek: AC bemenet = teljes bemenet − DC bemenet; akkumulátor = teljes kimenet − teljes bemenet (pozitív = kisütés, negatív = töltés; a veszteségeket nem tartalmazza).

## MQTT kimenet

| Topic            | Tartalom                                                                            |
| ---------------- | ----------------------------------------------------------------------------------- |
| `<topic>/state`  | JSON állapot (retained), minden új mérésnél                                         |
| `<topic>/status` | `online` / `offline` (retained; a híd LWT-je, tehát a híd leállásakor is `offline`) |

A `<topic>` alapból `fossibot/<MAC kettőspontok nélkül, kisbetűvel>`, beállítható.

```json
{
  "ts": "2027-01-01T14:30:00.000Z",
  "connected": true,
  "soc": 89.4,
  "totalInput": 350,
  "dcInput": 200,
  "acInput": 150,
  "totalOutput": 120,
  "battery": -230,
  "remainingMinutes": 540,
  "acOutputVoltage": 230.1,
  "acOutputFrequency": 50,
  "acInputVoltage": 229.8,
  "acInputFrequency": 50,
  "outputs": {
    "acInput": true,
    "acOutput": true,
    "usb": false,
    "dc": false,
    "light": false
  }
}
```

Ha a BLE-kapcsolat megszakad, a híd `{"connected": false, …}` állapotot küld (az utolsó értékek nélkül), és újracsatlakozik.

## Konfiguráció (környezeti változók)

| Változó                                                 | Alap                         | Jelentés                                                                    |
| ------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| `FOSSIBOT_MAC`                                          | kötelező (kivéve `SIMULATE`) | A powerbox BLE MAC-címe, pl. `AA:BB:CC:DD:EE:FF`                            |
| `MQTT_URL`                                              | `mqtt://localhost:1883`      | Broker                                                                      |
| `MQTT_USERNAME`, `MQTT_PASSWORD` (`MQTT_PASSWORD_FILE`) | –                            | Hitelesítés                                                                 |
| `MQTT_TOPIC`                                            | `fossibot/<mac>`             | A topic-előtag                                                              |
| `POLL_INTERVAL_MS`                                      | `30000`                      | Saját lekérdezés időköze (a powerbox magától is küld)                       |
| `BLE_ADAPTER`                                           | az alapértelmezett           | pl. `hci0`                                                                  |
| `RECONNECT_MAX_MS`                                      | `60000`                      | Újracsatlakozási várakozás felső határa (exponenciális visszalépés 2 s-tól) |
| `HEALTH_PORT`                                           | `8080`                       | HTTP `/health` (`0` = kikapcsolva)                                          |
| `LOG_LEVEL`                                             | `info`                       | `error`, `warn`, `info`, `debug`                                            |
| `SIMULATE`                                              | –                            | `1`: BLE nélkül szimulált adatokat küld (teszteléshez)                      |

## Követelmények

| Az.  | Követelmény                                                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-01 | A híd a megadott MAC-című eszközhöz csatlakozik, feliratkozik az értesítésekre, azonnal és `POLL_INTERVAL_MS`-enként lekérdezi a regisztereket.                                         |
| F-02 | A töredékesen érkező választ összerakja; hibás CRC-jű vagy hosszú keretet eldob és naplóz (ismétlődő hibát nem áraszt).                                                                 |
| F-03 | Minden érvényes keret után `<topic>/state`-re küldi a dekódolt JSON-t (retained).                                                                                                       |
| F-04 | Kapcsolatvesztéskor `connected: false` állapotot küld, exponenciális visszalépéssel újracsatlakozik; 3 × `POLL_INTERVAL_MS` válasz nélkül a kapcsolatot halottnak tekinti és újraépíti. |
| F-05 | `<topic>/status`: `online` induláskor, `offline` leálláskor és LWT-ként.                                                                                                                |
| F-06 | `GET /health`: 200, ha az MQTT kapcsolódva van (a BLE állapota a válaszban, de nem teszi hibássá, mert a powerbox kikapcsolása nem a híd hibája).                                       |
| F-07 | `SIMULATE=1`: BLE nélkül, változó értékekkel ugyanezt a JSON-t küldi.                                                                                                                   |
| F-08 | `npm run scan`: kiírja a közelben hirdető BrightEMS-eszközöket (`POWER-…` név) a MAC-címükkel.                                                                                          |
| N-01 | Konténerben fut (amd64, arm64); a gép BlueZ-ét D-Buson éri el (`/run/dbus/system_bus_socket` csatolása), privilegizált mód és `bluetoothd`-leállítás nélkül.                            |
| N-02 | Egységtesztek a protokollra (CRC, kérés, keret-összerakás, dekódolás) és a JSON-állapotra.                                                                                              |
