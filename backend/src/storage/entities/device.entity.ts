import type { DeviceType, PhaseId } from '@iot-sim/shared';
import {
  Column,
  Entity,
  OneToMany,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { SwitchEntity } from './switch.entity.js';
import { TemperatureSensorEntity } from './temperature-sensor.entity.js';

@Entity({ name: 'devices' })
export class DeviceEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  type: DeviceType;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  /** ShellyConfig vagy TasmotaConfig JSON-ként */
  @Column({ type: 'text' })
  config: string;

  /** Egyfázisú eszköz fázisa (L1, L2, L3); háromfázisúnál NULL */
  @Column({ type: 'varchar', length: 2, nullable: true })
  phase: PhaseId | null;

  /** Típusfüggő futási állapot JSON-ként (pl. `{ channels }`); NULL, ha nincs */
  @Column({ type: 'text', nullable: true })
  state: string | null;

  /** A Shelly deviceId, ill. a Tasmota topic: eszközök között egyedi */
  @Column({ name: 'identity', type: 'text', unique: true })
  identity: string;

  @Column({ name: 'created_at', type: 'text' })
  createdAt: string;

  @Column({ name: 'updated_at', type: 'text' })
  updatedAt: string;

  @OneToMany(() => SwitchEntity, (s) => s.device, { cascade: true })
  switches: Relation<SwitchEntity[]>;

  @OneToMany(() => TemperatureSensorEntity, (s) => s.device, { cascade: true })
  sensors: Relation<TemperatureSensorEntity[]>;
}
