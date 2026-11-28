import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { DeviceEntity } from './device.entity.js';
import { SwitchGroupEntity } from './switch-group.entity.js';

/**
 * Egy kapcsoló egy csoportban. Csak az eszközre hivatkozik külső kulccsal (törléskor
 * láncolva): a kapcsolósorokat az eszköz módosítása újraírja, így a kapcsolóra mutató
 * kulcs minden szerkesztéskor kiürítené a csoportot. A megszűnt kapcsolókat (pl. kevesebb
 * relé) a szolgáltatás olvasáskor takarítja el.
 */
@Entity({ name: 'switch_group_members' })
export class SwitchGroupMemberEntity {
  @PrimaryColumn({ name: 'group_id', type: 'text' })
  groupId: string;

  @PrimaryColumn({ name: 'device_id', type: 'text' })
  deviceId: string;

  @PrimaryColumn({ type: 'integer' })
  idx: number;

  /** A tag helye a csoporton belül (a felületen megadott sorrend). */
  @Column({ type: 'integer' })
  position: number;

  @ManyToOne(() => SwitchGroupEntity, (g) => g.members, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'group_id' })
  group: Relation<SwitchGroupEntity>;

  @ManyToOne(() => DeviceEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: Relation<DeviceEntity>;
}
