# Fossibot BLE → MQTT híd

Kis önálló szolgáltatás, amely Bluetooth Low Energy-n kiolvassa egy FOSSiBOT (BrightEMS
alapú, pl. F2400) powerbox adatait, és MQTT-re teszi ki őket, ahonnan az energiamonitor
(vagy bármi más, pl. Home Assistant) olvashatja. Csak olvas, a powerboxot nem vezérli.

Részletes leírás: [docs/fossibot-bridge-specifikacio.md](../docs/fossibot-bridge-specifikacio.md).
A protokoll leírását a [ceeah/fossibot_ble](https://github.com/ceeah/fossibot_ble) projekt
dokumentációja alapján írtuk meg újra.

> A powerboxhoz egyszerre csak egy Bluetooth-kapcsolat lehet: amíg a híd csatlakozva van,
> a BrightEMS app Bluetooth-on nem éri el (Wi-Fin igen).

## Kiküldött adatok

- `fossibot/<mac kisbetűvel, kettőspont nélkül>/state` (retained JSON), kb. a
  `POLL_INTERVAL_MS` ütemében és minden változáskor:

  ```json
  {
    "ts": "2027-01-01T12:00:00.000Z",
    "connected": true,
    "soc": 89.4,
    "totalInput": 350,
    "dcInput": 200,
    "acInput": 150,
    "totalOutput": 120,
    "battery": -230,
    "remainingMinutes": null,
    "acOutputVoltage": 230.1,
    "acOutputFrequency": 50,
    "acInputVoltage": 229.8,
    "acInputFrequency": 50.02,
    "outputs": {
      "acInput": true,
      "acOutput": true,
      "usb": true,
      "dc": false,
      "light": false
    }
  }
  ```

  Teljesítmények wattban; `battery` pozitív = kisütés, negatív = töltés; a `soc` százalék.
  Ha a BLE-kapcsolat megszakad: `{"ts": "…", "connected": false}`.

- `fossibot/<mac>/status`: `online` / `offline` (retained, az offline a broker „végakarata”).

## Beállítás (környezeti változók)

| Változó                          | Alapérték               | Leírás                                                     |
| -------------------------------- | ----------------------- | ---------------------------------------------------------- |
| `FOSSIBOT_MAC`                   | –                       | A powerbox Bluetooth-címe (kötelező, kivéve szimuláció)    |
| `MQTT_URL`                       | `mqtt://localhost:1883` | Broker címe (`mqtt://`, `mqtts://`, `ws://`, `wss://`)     |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | –                       | Ha a broker kéri; a jelszó fájlból: `MQTT_PASSWORD_FILE`   |
| `MQTT_TOPIC`                     | `fossibot/<mac>`        | Az alap topic (`/state`, `/status` kerül mögé)             |
| `POLL_INTERVAL_MS`               | `30000`                 | Lekérdezési időköz                                         |
| `BLE_ADAPTER`                    | alapértelmezett         | Pl. `hci1`, ha több Bluetooth-adapter van                  |
| `RECONNECT_MAX_MS`               | `60000`                 | Újracsatlakozási várakozás felső határa (2 s-ról duplázva) |
| `HEALTH_PORT`                    | `8080`                  | `GET /health` portja, `0` = kikapcsolva                    |
| `LOG_LEVEL`                      | `info`                  | `error`, `warn`, `info`, `debug`                           |
| `SIMULATE`                       | –                       | `1`: szimulált powerbox Bluetooth nélkül                   |

A `/health` 200-at ad, ha az MQTT-kapcsolat él (különben 503); a BLE állapota is benne van a
válaszban, de nem teszi hibássá, hiszen a kikapcsolt powerbox nem a híd hibája.

## A powerbox címének megkeresése

A gépen (vagy a konténerben) a powerbox Bluetooth-a legyen bekapcsolva, és a BrightEMS app
ne legyen hozzá Bluetooth-on csatlakozva:

```sh
npm run build -w fossibot-bridge && npm run scan -w fossibot-bridge
# vagy a kész képpel:
docker run --rm -v /run/dbus:/run/dbus:ro ghcr.io/kisdaniel/fossibot-bridge node dist/scan.js
```

A `POWER-…` nevű eszköz címe kell (`SCAN_SECONDS=30` hosszabb keresés, `SCAN_ALL=1` minden eszköz).
Ugyanez a gépen: `bluetoothctl scan le`.

## Futtatás konténerben

A híd a gép BlueZ-ét (bluetoothd) használja a D-Buson keresztül, ezért a gép `/run/dbus`
könyvtárát kell a konténerbe csatolni. Privileged mód, host hálózat vagy külön jogosultság
nem kell, és a gépen futó bluetoothd-t sem kell leállítani.

```sh
docker run -d --name fossibot-bridge --restart unless-stopped \
  -v /run/dbus:/run/dbus:ro \
  -e FOSSIBOT_MAC=AA:BB:CC:DD:EE:FF \
  -e MQTT_URL=mqtt://192.168.1.10:1883 \
  ghcr.io/kisdaniel/fossibot-bridge:latest
```

Előfeltételek a gépen: `bluez` telepítve, `bluetoothd` fut, az adapter be van kapcsolva
(`bluetoothctl show` → `Powered: yes`). A powerbox legfeljebb néhány méterre legyen.

**Root felhasználó:** a kép rootként fut, mert a BlueZ alapértelmezett D-Bus-szabályai a
Bluetooth-t csak a rootnak (és a gép `bluetooth` csoportjának) engedik. A csoportot a gép
D-Busa a gép felhasználói alapján dönti el, ezért a konténerben hozzáadott csoport nem segít.
Nem rootként futtatáshoz a gépen egy szabályfájl kell, pl. `/etc/dbus-1/system.d/fossibot-bridge.conf`:

```xml
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-BUS Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <policy user="1000">
    <allow send_destination="org.bluez"/>
  </policy>
</busconfig>
```

majd `docker run --user 1000 …` (a gépen az 1000-es felhasználó ne legyen más célra használva).

Ha a gépen AppArmor fut, és a konténer nem éri el a D-Bust (`Access denied`), a konténerre
`--security-opt apparmor=unconfined` (Kubernetesben `appArmorProfile: {type: Unconfined}`) kell.

### Docker Compose

A [deploy/docker-compose](deploy/docker-compose) a hidat egy gépen futtatja (pl. a powerbox
melletti Raspberry Pi-n), Kubernetes nélkül:

```sh
cd fossibot-bridge/deploy/docker-compose
cp fossibot.env.example fossibot.env   # FOSSIBOT_MAC, MQTT_URL (nincs a gitben)
docker compose up -d                   # a kész GHCR-képpel; helyben építve: up -d --build
docker compose logs -f
```

A powerbox címe ugyanitt kereshető: `docker compose run --rm fossibot-bridge node dist/scan.js`.

Powerbox nélküli kipróbáláshoz van egy saját broker is (`broker` profil): a `fossibot.env`-ben
`SIMULATE=1` és `MQTT_URL=mqtt://mosquitto:1883`, majd

```sh
docker compose --profile broker up -d --build
docker compose exec mosquitto mosquitto_sub -t 'fossibot/#' -v
```

Ha a broker ugyanazon a gépen fut a compose-on kívül, a konténerből nem `localhost`-ként
érhető el: a gép IP-címét kell megadni, vagy a `network_mode: host` sort bekapcsolni.
Docker Desktopon (macOS, Windows) nincs BlueZ, ott csak a szimuláció működik.

### Kubernetes

A [deploy/kubernetes](deploy/kubernetes) az energiamonitor névterébe telepíti a hidat, arra a
gépre rögzítve, amelyik a powerbox mellett van. Előtte a `deployment.yaml`-ban a gép nevét
(`kubectl get nodes`), a `FOSSIBOT_MAC`-et és az `MQTT_URL`-t kell beírni. Ha a broker jelszót
kér:

```sh
microk8s kubectl -n energy-monitor create secret generic fossibot-bridge-mqtt \
  --from-literal=MQTT_USERNAME=… --from-literal=MQTT_PASSWORD=…
microk8s kubectl apply -k fossibot-bridge/deploy/kubernetes
```

A kép a GitHub Container Registryben: `ghcr.io/kisdaniel/fossibot-bridge` (amd64 és arm64),
a `main` minden változásakor (`latest`) és `fossibot-bridge-v1.2.3` címkére (`1.2.3`).

## Fejlesztés

```sh
npm run build -w fossibot-bridge
npm test -w fossibot-bridge
npm run lint -w fossibot-bridge
# szimulált powerbox egy helyi brokerre (pl. az energiamonitor mock brokere: npm run start:energy-mock)
npm run simulate -w fossibot-bridge
```

Felépítés: `protocol.ts` (Modbus-keretek, CRC, regiszterek dekódolása), `ble-source.ts`
(node-ble, BlueZ/D-Bus, újracsatlakozás, figyelő), `simulated-source.ts`, `bridge.ts` (MQTT),
`health.ts`, `config.ts`, `scan.ts`.
