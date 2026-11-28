import type { SwitchGroup, SwitchGroupMember } from '@iot-sim/shared';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { SwitchGroupMemberEntity } from './entities/switch-group-member.entity.js';
import { SwitchGroupEntity } from './entities/switch-group.entity.js';

/** A kapcsolócsoportok tárolása; a tagok cseréje és a csoport mentése egy tranzakció. */
@Injectable()
export class SwitchGroupStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(): Promise<SwitchGroup[]> {
    const groups = await this.dataSource.getRepository(SwitchGroupEntity).find({
      relations: { members: true },
      order: { createdAt: 'ASC', members: { position: 'ASC' } },
    });
    return groups.map(toGroup);
  }

  async get(id: string): Promise<SwitchGroup | null> {
    const group = await this.dataSource
      .getRepository(SwitchGroupEntity)
      .findOne({
        where: { id },
        relations: { members: true },
        order: { members: { position: 'ASC' } },
      });
    return group ? toGroup(group) : null;
  }

  /** Van-e már ilyen MQTT-név (kis- és nagybetűtől függetlenül), a megadott csoporton kívül. */
  async mqttNameTaken(mqttName: string, exceptId?: string): Promise<boolean> {
    const query = this.dataSource
      .getRepository(SwitchGroupEntity)
      .createQueryBuilder('g')
      .where('g.mqtt_name = :name COLLATE NOCASE', { name: mqttName });
    if (exceptId) query.andWhere('g.id != :id', { id: exceptId });
    return (await query.getCount()) > 0;
  }

  /** Létrehozás vagy teljes csere (megnevezés, MQTT-név és a tagok sorrendben). */
  async save(group: SwitchGroup): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.save(SwitchGroupEntity, {
        id: group.id,
        name: group.name,
        mqttName: group.mqttName,
        createdAt: group.createdAt,
        updatedAt: group.updatedAt,
      });
      await manager.delete(SwitchGroupMemberEntity, { groupId: group.id });
      if (group.members.length > 0) {
        await manager.insert(
          SwitchGroupMemberEntity,
          group.members.map((m, position) => ({
            groupId: group.id,
            deviceId: m.deviceId,
            idx: m.switchIndex,
            position,
          })),
        );
      }
    });
  }

  /** Tagok törlése (megszűnt kapcsolók eltakarítása). */
  async removeMembers(
    groupId: string,
    members: readonly SwitchGroupMember[],
  ): Promise<void> {
    for (const m of members) {
      await this.dataSource
        .getRepository(SwitchGroupMemberEntity)
        .delete({ groupId, deviceId: m.deviceId, idx: m.switchIndex });
    }
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.dataSource
      .getRepository(SwitchGroupEntity)
      .delete({ id });
    return (result.affected ?? 0) > 0;
  }
}

function toGroup(entity: SwitchGroupEntity): SwitchGroup {
  return {
    id: entity.id,
    name: entity.name,
    mqttName: entity.mqttName,
    members: [...(entity.members ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({ deviceId: m.deviceId, switchIndex: m.idx })),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}
