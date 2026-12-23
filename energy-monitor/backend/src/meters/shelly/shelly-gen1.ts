import { phaseIndex, type PhaseValues } from '@energy-monitor/shared';
import type { ShellyGen1MeterConfig } from '../../config/energy-config.js';

/**
 * Shelly Gen1 mérő: a teljesítményt egyszerű számként küldi a
 * <előtag>/relay/<n>/power (relés eszközök) vagy <előtag>/emeter/<n>/power
 * (Shelly EM, 3EM) topicra. Forrás: https://shelly-api-docs.shelly.cloud/gen1/#mqtt
 */
export class ShellyGen1DeviceState {
  /** A figyelt topicok, a fázisindexszel (0..2), ahová az érték kerül. */
  readonly topics: ReadonlyMap<string, number>;
  private readonly values = new Map<number, number>();

  constructor(readonly config: ShellyGen1MeterConfig) {
    const topics = new Map<string, number>();
    if (config.phases === 3) {
      for (let i = 0; i < 3; i++)
        topics.set(`${config.topicPrefix}/emeter/${i}/power`, i);
    } else {
      topics.set(
        `${config.topicPrefix}/${config.meter}/${config.channel}/power`,
        phaseIndex(config.phase ?? 'L1'),
      );
    }
    this.topics = topics;
  }

  /** Egy bejövő üzenet; igazat ad, ha a mérő egyik topicjára jött érvényes szám. */
  apply(topic: string, payload: string): boolean {
    const index = this.topics.get(topic);
    if (index === undefined) return false;
    const text = payload.trim();
    const value = Number(text);
    if (text === '' || !Number.isFinite(value)) return false;
    this.values.set(index, value);
    return true;
  }

  /** Fázisonkénti teljesítmény, vagy null, amíg nem jött meg minden szükséges érték. */
  power(): PhaseValues | null {
    const sign = this.config.invert ? -1 : 1;
    const result: PhaseValues = [0, 0, 0];
    for (const index of this.topics.values()) {
      const value = this.values.get(index);
      if (value === undefined) return null;
      result[index] = sign * value;
    }
    return result;
  }
}
