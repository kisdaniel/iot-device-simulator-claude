import {
  Column,
  Entity,
  OneToMany,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { SwitchGroupMemberEntity } from './switch-group-member.entity.js';

@Entity({ name: 'switch_groups' })
export class SwitchGroupEntity {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  /** Egyedi (kis- és nagybetűtől függetlenül); ebből képződnek a csoport MQTT-topicjai. */
  @Column({ name: 'mqtt_name', type: 'text', unique: true })
  mqttName: string;

  @Column({ name: 'created_at', type: 'text' })
  createdAt: string;

  @Column({ name: 'updated_at', type: 'text' })
  updatedAt: string;

  @OneToMany(() => SwitchGroupMemberEntity, (m) => m.group, { cascade: false })
  members: Relation<SwitchGroupMemberEntity[]>;
}
