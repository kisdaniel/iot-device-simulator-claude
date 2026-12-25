import type { Device } from '@iot-sim/shared';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import {
  deviceColumns,
  stateColumn,
  toDevice,
  toSensorEntity,
  toSwitchEntity,
} from './device.mapper.js';
import { DeviceEntity } from './entities/device.entity.js';
import { SwitchEntity } from './entities/switch.entity.js';
import { TemperatureSensorEntity } from './entities/temperature-sensor.entity.js';

/** Az eszközök tárolása az SQLite adatbázisban. */
@Injectable()
export class DeviceStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(DeviceEntity)
    private readonly devices: Repository<DeviceEntity>,
    @InjectRepository(SwitchEntity)
    private readonly switches: Repository<SwitchEntity>,
    @InjectRepository(TemperatureSensorEntity)
    private readonly sensors: Repository<TemperatureSensorEntity>,
  ) {}

  async list(): Promise<Device[]> {
    const rows = await this.devices.find({
      relations: { switches: true, sensors: true },
      order: { createdAt: 'ASC' },
    });
    return rows.map(toDevice);
  }

  /** Új eszköz a kapcsolóival és szenzoraival együtt, egy tranzakcióban. */
  async insert(device: Device): Promise<void> {
    const now = new Date().toISOString();
    await this.dataSource.transaction(async (manager) => {
      await manager.insert(DeviceEntity, {
        id: device.id,
        ...deviceColumns(device),
        createdAt: now,
        updatedAt: now,
      });
      if (device.switches.length > 0) {
        await manager.insert(
          SwitchEntity,
          device.switches.map((s) => toSwitchEntity(device.id, s)),
        );
      }
      if (device.sensors.length > 0) {
        await manager.insert(
          TemperatureSensorEntity,
          device.sensors.map((s) => toSensorEntity(device.id, s)),
        );
      }
    });
  }

  /** Az eszköz saját oszlopai (név, engedélyezés, konfiguráció). */
  async update(device: Device): Promise<void> {
    await this.devices.update(
      { id: device.id },
      { ...deviceColumns(device), updatedAt: new Date().toISOString() },
    );
  }

  /** A kapcsolók és a hőmérők pillanatnyi állapota (kimenet, mérő, hőmérséklet). */
  async saveState(device: Device): Promise<void> {
    if (device.channels || device.inverter) {
      await this.devices.update(
        { id: device.id },
        { state: stateColumn(device) },
      );
    }
    await this.switches.save(
      device.switches.map((s) => toSwitchEntity(device.id, s)),
    );
    if (device.sensors.length > 0) {
      await this.sensors.save(
        device.sensors.map((s) => toSensorEntity(device.id, s)),
      );
    }
  }

  /**
   * Az eszköz sora, valamint a kapcsolók és a hőmérők teljes cseréje
   * (pl. az Add-on vagy a relék számának átállítása után).
   */
  async updateWithChildren(device: Device): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        DeviceEntity,
        { id: device.id },
        { ...deviceColumns(device), updatedAt: new Date().toISOString() },
      );
      await manager.delete(SwitchEntity, { deviceId: device.id });
      await manager.insert(
        SwitchEntity,
        device.switches.map((s) => toSwitchEntity(device.id, s)),
      );
      await manager.delete(TemperatureSensorEntity, { deviceId: device.id });
      if (device.sensors.length > 0) {
        await manager.insert(
          TemperatureSensorEntity,
          device.sensors.map((s) => toSensorEntity(device.id, s)),
        );
      }
    });
  }

  /**
   * Import: törlés, frissítés (a kapcsolók és a hőmérők cseréjével) és beszúrás egyetlen
   * tranzakcióban; hiba esetén semmi nem változik. Az új eszközök a megadott sorrendben
   * kerülnek a lista végére.
   */
  async applyImport(changes: {
    create: readonly Device[];
    update: readonly Device[];
    remove: readonly string[];
  }): Promise<void> {
    const now = Date.now();
    await this.dataSource.transaction(async (manager) => {
      for (const id of changes.remove) {
        await manager.delete(DeviceEntity, { id });
      }
      for (const device of changes.update) {
        await manager.update(
          DeviceEntity,
          { id: device.id },
          { ...deviceColumns(device), updatedAt: new Date(now).toISOString() },
        );
        await manager.delete(SwitchEntity, { deviceId: device.id });
        await manager.delete(TemperatureSensorEntity, { deviceId: device.id });
        await this.insertChildren(manager, device);
      }
      for (const [i, device] of changes.create.entries()) {
        // A lista a létrehozás ideje szerint rendez: ezredmásodpercenként egy, a fájl sorrendjében.
        const createdAt = new Date(now + i).toISOString();
        await manager.insert(DeviceEntity, {
          id: device.id,
          ...deviceColumns(device),
          createdAt,
          updatedAt: createdAt,
        });
        await this.insertChildren(manager, device);
      }
    });
  }

  private async insertChildren(
    manager: EntityManager,
    device: Device,
  ): Promise<void> {
    if (device.switches.length > 0) {
      await manager.insert(
        SwitchEntity,
        device.switches.map((s) => toSwitchEntity(device.id, s)),
      );
    }
    if (device.sensors.length > 0) {
      await manager.insert(
        TemperatureSensorEntity,
        device.sensors.map((s) => toSensorEntity(device.id, s)),
      );
    }
  }

  /** Törlés; a kapcsolók és a szenzorok a külső kulcs miatt vele együtt törlődnek. */
  async delete(id: string): Promise<void> {
    await this.devices.delete({ id });
  }
}
