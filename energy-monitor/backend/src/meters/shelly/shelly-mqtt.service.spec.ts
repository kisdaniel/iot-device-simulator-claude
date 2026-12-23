import { parseEnergyConfig } from '../../config/energy-config.js';
import { EnergyState } from '../../energy/energy-state.service.js';
import { ShellyMqttService } from './shelly-mqtt.service.js';

describe('ShellyMqttService üzenetfeldolgozás', () => {
  // Valódi Shelly Plus 2PM üzenetek egyéni MQTT-előtaggal.
  const config = parseEnergyConfig({
    grid: { id: 'main', type: 'fronius-meter', host: 'http://h' },
    consumers: [
      {
        id: 'haloszoba-klima',
        type: 'shelly-gen2',
        phases: 1,
        phase: 'L1',
        topicPrefix: 'haloszoba-klima',
        component: 'switch:0',
      },
    ],
  });

  it('a status/switch:0 és az events/rpc NotifyStatus üzenetből olvas', () => {
    const state = new EnergyState(config);
    const service = new ShellyMqttService(config, state);

    service.onMessage(
      'haloszoba-klima/events/rpc',
      '{"src":"shellyplus2pm-1c6920465054","dst":"haloszoba-klima/events","method":"NotifyStatus","params":{"ts":1798022473.84,"switch:0":{"id":0,"apower":349.1}}}',
      1000,
    );
    expect(state.reading('haloszoba-klima')?.power).toEqual([349.1, 0, 0]);

    service.onMessage(
      'haloszoba-klima/status/switch:0',
      '{"id":0, "source":"mqtt", "output":true, "apower":351.2, "voltage":237.4, "freq":50.0, "current":1.776, "pf":0.83, "aenergy":{"total":7945.153,"by_minute":[1427.385,6142.861,3981.231],"minute_ts":1798022472},"temperature":{"tC":53.2, "tF":127.7}}',
      2000,
    );
    expect(state.reading('haloszoba-klima')).toEqual({
      power: [351.2, 0, 0],
      at: 2000,
    });

    // Részleges értesítés apower nélkül: az utolsó teljesítmény marad, az idő frissül.
    service.onMessage(
      'haloszoba-klima/events/rpc',
      '{"src":"shellyplus2pm-1c6920465054","dst":"haloszoba-klima/events","method":"NotifyStatus","params":{"ts":1798022475.84,"switch:0":{"id":0,"current":1.735}}}',
      3000,
    );
    expect(state.reading('haloszoba-klima')).toEqual({
      power: [351.2, 0, 0],
      at: 3000,
    });
  });
});
