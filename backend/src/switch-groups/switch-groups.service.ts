import { randomUUID } from 'node:crypto';
import {
  type DeviceView,
  mqttGroupName,
  MQTT_GROUP_NAME_MAX,
  type SwitchGroup,
  type SwitchGroupMember,
  type SwitchGroupRequest,
} from '@iot-sim/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SimulationService } from '../simulation/simulation.service.js';
import { SwitchGroupStore } from '../storage/switch-group.store.js';

/**
 * Kapcsolócsoportok: megnevezés, egyedi MQTT-csoportnév és tetszőleges számú kapcsoló.
 * Egy kapcsoló több csoportban is lehet. A törölt eszközök tagságát az adatbázis
 * láncolva törli; a megszűnt kapcsolókét (pl. kevesebb relé) ez a szolgáltatás
 * olvasáskor takarítja el.
 */
@Injectable()
export class SwitchGroupsService {
  constructor(
    private readonly store: SwitchGroupStore,
    private readonly simulation: SimulationService,
  ) {}

  async list(): Promise<SwitchGroup[]> {
    const groups = await this.store.list();
    return Promise.all(groups.map((g) => this.prune(g)));
  }

  async get(id: string): Promise<SwitchGroup> {
    const group = await this.store.get(id);
    if (!group) throw new NotFoundException(`Nincs ilyen csoport: ${id}`);
    return this.prune(group);
  }

  async create(request: SwitchGroupRequest): Promise<SwitchGroup> {
    const now = new Date().toISOString();
    const group: SwitchGroup = {
      id: randomUUID(),
      name: request.name,
      mqttName: await this.resolveMqttName(request),
      members: this.checkMembers(request.members),
      createdAt: now,
      updatedAt: now,
    };
    await this.store.save(group);
    return group;
  }

  async update(id: string, request: SwitchGroupRequest): Promise<SwitchGroup> {
    const current = await this.get(id);
    const group: SwitchGroup = {
      ...current,
      name: request.name,
      mqttName: await this.resolveMqttName(request, id),
      members: this.checkMembers(request.members),
      updatedAt: new Date().toISOString(),
    };
    await this.store.save(group);
    return group;
  }

  async remove(id: string): Promise<void> {
    if (!(await this.store.delete(id))) {
      throw new NotFoundException(`Nincs ilyen csoport: ${id}`);
    }
  }

  /**
   * A megadott MQTT-név, ha foglalt: 409. Ha nincs megadva, a megnevezésből képződik,
   * és ütközésnél sorszámot kap (`nappali-2`).
   */
  private async resolveMqttName(
    request: SwitchGroupRequest,
    exceptId?: string,
  ): Promise<string> {
    const given = request.mqttName?.trim();
    if (given) {
      if (await this.store.mqttNameTaken(given, exceptId)) {
        throw new ConflictException(
          `Ez az MQTT-csoportnév már foglalt: ${given}`,
        );
      }
      return given;
    }
    const base = mqttGroupName(request.name);
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : `-${n}`;
      const candidate = `${base.slice(0, MQTT_GROUP_NAME_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
      if (!(await this.store.mqttNameTaken(candidate, exceptId)))
        return candidate;
    }
  }

  /** A tagok léteznek-e, és nincs-e közöttük ismétlődés. */
  private checkMembers(
    members: readonly SwitchGroupMember[],
  ): SwitchGroupMember[] {
    const devices = new Map(this.simulation.list().map((d) => [d.id, d]));
    const seen = new Set<string>();
    return members.map((member, i) => {
      const device = devices.get(member.deviceId);
      if (!device) {
        throw new BadRequestException(
          `members[${i}]: nincs ilyen eszköz: ${member.deviceId}`,
        );
      }
      if (!hasSwitch(device, member.switchIndex)) {
        throw new BadRequestException(
          `members[${i}]: a(z) „${device.name}” eszköznek nincs ${member.switchIndex}. kapcsolója`,
        );
      }
      const key = `${member.deviceId}:${member.switchIndex}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          `members[${i}]: a(z) „${device.name}” ${member.switchIndex}. kapcsolója kétszer szerepel`,
        );
      }
      seen.add(key);
      return { deviceId: member.deviceId, switchIndex: member.switchIndex };
    });
  }

  /** A megszűnt kapcsolók tagságát törli, és a csoportot nélkülük adja vissza. */
  private async prune(group: SwitchGroup): Promise<SwitchGroup> {
    const devices = new Map(this.simulation.list().map((d) => [d.id, d]));
    const stale = group.members.filter((m) => {
      const device = devices.get(m.deviceId);
      return !device || !hasSwitch(device, m.switchIndex);
    });
    if (stale.length === 0) return group;
    await this.store.removeMembers(group.id, stale);
    return {
      ...group,
      members: group.members.filter((m) => !stale.includes(m)),
    };
  }
}

function hasSwitch(device: DeviceView, index: number): boolean {
  return device.switches.some((s) => s.index === index);
}
