import type { DeviceProfile } from '../../device-profile.js';

/**
 * Fronius GEN24: nem MQTT-n, hanem a Solar API-n (HTTP) kommunikál, ezt a
 * FroniusController szolgálja ki. A profil csak az életciklust adja: az eszköz
 * a brokerkapcsolattól függetlenül elérhető, amíg be van kapcsolva.
 */
export class FroniusProfile implements DeviceProfile {
  readonly type = 'fronius-gen24' as const;
  readonly transport = 'http' as const;

  subscriptions(): string[] {
    return [];
  }

  onStart(): void {}
  onStop(): void {}
  onMessage(): void {}
  onSwitchChanged(): void {}
  onMeterChanged(): void {}
  onSensorChanged(): void {}
  onTick(): void {}
}
