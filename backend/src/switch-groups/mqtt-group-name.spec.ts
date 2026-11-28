import { MQTT_GROUP_NAME_PATTERN, mqttGroupName } from '@iot-sim/shared';

describe('mqttGroupName', () => {
  it.each([
    ['Nappali lámpák', 'nappali-lampak'],
    ['Árvíztűrő tükörfúrógép!', 'arvizturo-tukorfurogep'],
    ['Első_emelet / Kert 2', 'elso-emelet-kert-2'],
    ['  --  ', 'csoport'],
    ['', 'csoport'],
  ])('%j → %j', (name, expected) => {
    expect(mqttGroupName(name)).toBe(expected);
  });

  it('mindig érvényes és legfeljebb 64 karakter, kötőjel nélküli véggel', () => {
    const long = mqttGroupName(`${'a'.repeat(63)} b`);
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long.endsWith('-')).toBe(false);
    for (const name of ['ŐŰ ő ű', '日本語', 'x'.repeat(300), 'A-B--C']) {
      expect(mqttGroupName(name)).toMatch(MQTT_GROUP_NAME_PATTERN);
    }
  });
});
