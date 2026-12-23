# Energiamonitor Kubernetesen (microk8s)

Javasolt telepítés egy géphez kötött helyi kötettel. A példák microk8s-re (`microk8s kubectl`) és egy Raspberry Pi 4-re (`raspberrypi4-docker1`, arm64) szólnak, de bármely Kubernetesen működnek.

| Fájl | Tartalom |
| --- | --- |
| `kustomization.yaml` | Összefogja a többit; a konfigurációból ConfigMapet, a `secret.env`-ből Secretet készít |
| `namespace.yaml` | `energy-monitor` névtér |
| `storageclass.yaml` | `local-storage` StorageClass (`WaitForFirstConsumer`); csak ha még nincs a fürtben |
| `storage.yaml` | PersistentVolume a gép egy könyvtárán, és a hozzá tartozó PersistentVolumeClaim |
| `deployment.yaml` | 1 példány a kötet gépéhez kötve, `Recreate` stratégia, health-ellenőrzés, nem root felhasználó |
| `service.yaml`, `ingress.yaml` | Elérés a fürtön belül és az NGINX ingressen át |

## 1. A kép

Az image tartalmazza a lefordított backendet és frontendet, és amd64-re és arm64-re is elkészül. Két lehetőség:

**a) GitHub Container Registry (javasolt).** A `.github/workflows/energy-monitor-image.yml` workflow a `main` ág minden energiamonitor-változásakor elkészíti a `ghcr.io/kisdaniel/energy-monitor:latest` képet, verziócímkére (pl. `git tag energy-monitor-v1.0.0 && git push --tags`) pedig a `:1.0.0` képet is. Kézzel is indítható az Actions fülön (*Run workflow*).

Ha a csomag privát (privát repó esetén alapból az), a fürtnek kell egy belépési Secret, egy `read:packages` jogú tokennel:

```bash
microk8s kubectl create namespace energy-monitor
microk8s kubectl -n energy-monitor create secret docker-registry ghcr-pull \
  --docker-server=ghcr.io --docker-username=<github-felhasználó> --docker-password=<token>
```

Utána a `deployment.yaml`-ban kapcsold be az `imagePullSecrets` részt. Ha a csomagot a GitHubon nyilvánosra állítod (*Package settings → Change visibility*), erre nincs szükség.

**b) A microk8s saját registryje.** `microk8s enable registry` után közvetlenül a Pi-n:

```bash
docker build -f energy-monitor/Dockerfile -t localhost:32000/energy-monitor:1 .
docker push localhost:32000/energy-monitor:1
```

Vagy egy gyorsabb gépről, keresztfordítással (a registryt a docker démonban *insecure-registries*-ként kell felvenni):

```bash
docker buildx build -f energy-monitor/Dockerfile --platform linux/arm64 \
  -t <pi-ip>:32000/energy-monitor:1 --push .
```

A `kustomization.yaml` `images` részében írd át a `newName`/`newTag` értéket.

> **Indításkor buildelni?** Megoldható lenne (egy initContainer klónozza és lefordítja a repót), de nem javaslom. A Pi-n egy Angular-build több perc és sok memória, minden újraindításkor lefutna, a podnak GitHub-hozzáférés kellene, és ha közben a hálózat nem elérhető, el sem indul. A kész kép gyorsan indul, és mindig pontosan ugyanaz fut.

## 2. Az adatkönyvtár a gépen

A `storage.yaml` PersistentVolume-ja a `raspberrypi4-docker1` gép `/var/lib/microk8s-persistent-volume/energy-monitor` könyvtárát használja. A podot a `deployment.yaml` `nodeAffinity` része köti ugyanerre a gépre. A PV saját `nodeAffinity`-je ehhez nem mindig elég (például `Immediate` kötési módú StorageClass-nál), ezért mindkét helyen meg kell adni. A könyvtárat előre létre kell hozni, a konténer felhasználójának (uid 1000) írhatóan:

```bash
sudo mkdir -p /var/lib/microk8s-persistent-volume/energy-monitor
sudo chown 1000:1000 /var/lib/microk8s-persistent-volume/energy-monitor
```

Ha a gép neve más (`microk8s kubectl get nodes`), írd át a `storage.yaml`-ban és a `deployment.yaml`-ban is. Ha a fürtben még nincs `local-storage` StorageClass, vedd fel a `storageclass.yaml`-t a `kustomization.yaml` `resources` listájába.

## 3. Konfiguráció és jelszó

```bash
cd energy-monitor/deploy/kubernetes
cp ../../config/energy.example.yaml energy.yaml       # mérők, MQTT, Fronius – szerkeszd
cp secret.env.example secret.env
npm run -s hash-password -w energy-monitor/backend    # a kiírt hash: AUTH_PASSWORD_HASH=
openssl rand -hex 32                                  # AUTH_SESSION_SECRET=
```

Az `energy.yaml` és a `secret.env` nincs a gitben. Ha nem kell jelszóvédelem, a `secret.env` maradhat üres, de a fájlnak léteznie kell. A Secretből érkező `AUTH_PASSWORD_HASH` felülírja a konfigurációs fájl `auth` részét. Az `AUTH_SESSION_SECRET` nélkül minden újraindítás (például egy frissítés) után újra be kell lépni.

## 4. Telepítés és frissítés

```bash
microk8s enable ingress            # ha még nincs
microk8s kubectl apply -k energy-monitor/deploy/kubernetes
microk8s kubectl -n energy-monitor get pods,pvc
microk8s kubectl -n energy-monitor logs deploy/energy-monitor
```

- **Konfiguráció módosítása:** szerkeszd az `energy.yaml`-t, és futtasd újra az `apply -k`-t. A ConfigMap neve a tartalom hash-ét viseli, ezért a Deployment magától újraindul. Hibás konfigurációnál a pod nem indul el, a naplóban (`logs`) látszik, mi a hiba.
- **Új kép** (`latest`): `microk8s kubectl -n energy-monitor rollout restart deploy/energy-monitor`.
- **Elérés:** az `ingress.yaml`-ban add meg a saját nevet (`energia.home.lan`), és vedd fel a DNS-be vagy a hosts fájlba a gép IP-jével. Ingress nélkül: `microk8s kubectl -n energy-monitor port-forward svc/energy-monitor 3100:80`, majd <http://localhost:3100>.
- **Hálózat:** a pod a gép hálózatán át éri el az MQTT brokert és a Fronius invertert (pl. `192.168.1.101`), ehhez nincs külön beállítás.

A `Recreate` stratégia miatt frissítéskor a régi pod előbb leáll, és kiírja a még gyűjtött energiaadatokat; csak utána indul az új. Két példány nem írhatja egyszerre ugyanazt az SQLite-fájlt.
