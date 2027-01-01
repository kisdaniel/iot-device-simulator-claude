/**
 * A közelben hirdető BrightEMS/FOSSiBOT eszközök keresése (név: POWER-…).
 *   npm run scan -w fossibot-bridge            # 15 s keresés
 *   SCAN_SECONDS=30 SCAN_ALL=1 npm run scan …  # minden eszköz
 */
import NodeBle from 'node-ble';

const seconds = Number(process.env.SCAN_SECONDS ?? 15);
const all = process.env.SCAN_ALL === '1';
const ble = NodeBle.createBluetooth();
const bluetooth = ble.bluetooth;
try {
  const adapter = process.env.BLE_ADAPTER
    ? await bluetooth.getAdapter(process.env.BLE_ADAPTER)
    : await bluetooth.defaultAdapter();
  console.log(`Keresés ${seconds} másodpercig (${await adapter.getName()})…`);
  if (!(await adapter.isDiscovering())) await adapter.startDiscovery();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  await adapter.stopDiscovery().catch(() => undefined);
  let found = 0;
  for (const mac of await adapter.devices()) {
    const device = await adapter.getDevice(mac);
    const name = await device.getName().catch(() => '');
    const rssi = await device.getRSSI().catch(() => '');
    if (!all && !/^POWER/i.test(name)) continue;
    found++;
    console.log(
      `${mac}  ${name || '(névtelen)'}  ${rssi ? `RSSI ${rssi}` : ''}`,
    );
  }
  if (!found)
    console.log(
      all
        ? 'Nem található eszköz.'
        : 'Nem található POWER-… eszköz (SCAN_ALL=1: minden eszköz).',
    );
} catch (err) {
  console.error(`Hiba: ${(err as Error).message}`);
  console.error(
    'Fut a bluetoothd, és elérhető a D-Bus (konténerben: /run/dbus/system_bus_socket csatolva)?',
  );
  process.exitCode = 1;
} finally {
  ble.destroy();
}
