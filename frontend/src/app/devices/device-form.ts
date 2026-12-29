import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  type CreateDeviceRequest,
  type Device,
  type DeviceType,
  defaultTasmotaTopic,
  FRONIUS_DEVICE_ID_PATTERN,
  froniusBasePath,
  isEnergyMeterType,
  isShellyType,
  isSinglePhaseDevice,
  PHASE_IDS,
  type PhaseId,
  SHELLY_ADDON_MAX_SENSORS,
  SHELLY_CHANNEL_COUNT,
  SHELLY_MODELS,
  SHELLY_SWITCH_COUNT,
  SHELLY_TYPE_GENERATIONS,
  type ShellyEmProfile,
  type ShellyDeviceType,
  type ShellyGeneration,
  shellyDeviceId,
  TASMOTA_DEFAULTS,
  TASMOTA_MAX_RELAYS,
  TASMOTA_MAX_SENSORS,
  TASMOTA_TELEPERIOD_MAX,
  TASMOTA_TELEPERIOD_MIN,
  type UpdateDeviceRequest,
} from '@iot-sim/shared';
import { Api, errorMessage } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { deviceTopics } from './device-labels';

/** Shelly topic-előtag: helyettesítő, szóköz és a két végén perjel nélkül (üres is lehet). */
const TOPIC_PREFIX = /^$|^(?!\/)[^\s#+]*[^\s#+/]$/;
/** Tasmota topic és csoporttopic: perjel, helyettesítő és szóköz nélkül (üres: alapérték). */
const TASMOTA_TOPIC = /^$|^[^\s#+/]+$/;
/** FullTopic: a %prefix% és a %topic% jelölő is kell. */
const FULL_TOPIC = /^(?=.*%prefix%)(?=.*%topic%)[^\s#+]+$/;
const MAC = /^[0-9a-fA-F]{12}$/;

function randomMac(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** Új eszköz felvétele (/devices/new) és meglévő szerkesztése (/devices/:id/edit). */
@Component({
  selector: 'app-device-form',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './device-form.html',
})
export class DeviceForm {
  private readonly api = inject(Api);
  private readonly store = inject(DeviceStore);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  /** Az útvonal paramétere; ha van, szerkesztés. */
  readonly id = input<string>();

  protected readonly addonCounts = range(1, SHELLY_ADDON_MAX_SENSORS);
  protected readonly relayCounts = range(1, TASMOTA_MAX_RELAYS);
  protected readonly tasmotaSensorCounts = range(0, TASMOTA_MAX_SENSORS);
  protected readonly teleMin = TASMOTA_TELEPERIOD_MIN;
  protected readonly teleMax = TASMOTA_TELEPERIOD_MAX;
  protected readonly defaults = TASMOTA_DEFAULTS;

  protected readonly form = this.fb.nonNullable.group({
    type: ['shelly-1pm' as DeviceType],
    name: ['', [Validators.required, Validators.maxLength(64)]],
    mac: [randomMac(), [Validators.required, Validators.pattern(MAC)]],
    enabled: [true],
    phase: ['L1' as PhaseId],
    shelly: this.fb.nonNullable.group({
      generation: [3 as ShellyGeneration],
      topicPrefix: ['', [Validators.maxLength(128), Validators.pattern(TOPIC_PREFIX)]],
      rpcNtf: [true],
      statusNtf: [true],
      enableControl: [true],
      addonEnabled: [false],
      sensorCount: [1],
      emProfile: ['triphase' as ShellyEmProfile],
    }),
    fronius: this.fb.nonNullable.group({
      deviceId: [
        `gen24-${randomMac().slice(-6)}`,
        [Validators.required, Validators.pattern(FRONIUS_DEVICE_ID_PATTERN)],
      ],
      phases: [3 as 1 | 3],
      hasMeter: [true],
      hasBattery: [true],
      inverterDeviceId: [1, [Validators.required, Validators.min(0), Validators.max(99)]],
      meterDeviceId: [0, [Validators.required, Validators.min(0), Validators.max(99)]],
    }),
    tasmota: this.fb.nonNullable.group({
      topic: ['', [Validators.maxLength(64), Validators.pattern(TASMOTA_TOPIC)]],
      fullTopic: [
        TASMOTA_DEFAULTS.fullTopic as string,
        [Validators.required, Validators.maxLength(128), Validators.pattern(FULL_TOPIC)],
      ],
      groupTopic: [
        TASMOTA_DEFAULTS.groupTopic as string,
        [Validators.required, Validators.maxLength(64), Validators.pattern(TASMOTA_TOPIC)],
      ],
      relayCount: [1],
      hasEnergy: [true],
      sensorCount: [0],
      telePeriod: [
        TASMOTA_DEFAULTS.telePeriod as number,
        [
          Validators.required,
          Validators.min(TASMOTA_TELEPERIOD_MIN),
          Validators.max(TASMOTA_TELEPERIOD_MAX),
        ],
      ],
      publishOnChange: [TASMOTA_DEFAULTS.publishOnChange as boolean],
      powerRetain: [TASMOTA_DEFAULTS.powerRetain as boolean],
      discovery: [false],
    }),
  });

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  protected readonly editing = computed(() => this.id() !== undefined);
  protected readonly device = computed(() => {
    const id = this.id();
    return id ? this.store.find(id) : undefined;
  });
  protected readonly notFound = computed(
    () => this.editing() && this.store.loaded() && !this.device(),
  );
  protected readonly isTasmota = computed(() => this.raw().type === 'tasmota');
  protected readonly isFronius = computed(() => this.raw().type === 'fronius-gen24');
  /** Egyfázisú-e a választott típus (a fázis csak ilyenkor adható meg). */
  protected readonly singlePhase = computed(() =>
    isSinglePhaseDevice({
      type: this.raw().type,
      fronius: { ...this.raw().fronius, phases: Number(this.raw().fronius.phases) as 1 | 3 },
    }),
  );
  protected readonly phaseIds = PHASE_IDS;
  protected readonly isShelly = computed(() => isShellyType(this.raw().type));
  /** A Solar API teljes címe a böngésző szerint (a szimulátor ugyanezen a címen fut élesben). */
  protected readonly froniusUrl = computed(
    () => `${location.origin}${froniusBasePath(this.raw().fronius)}/solar_api/v1/…`,
  );
  /** Csak mérő (Shelly 3EM-63): nincs kapcsoló, nincs Add-on, van mérőprofil. */
  protected readonly isMeter = computed(() => isEnergyMeterType(this.raw().type));
  /** A kiválasztott Shelly típus generációi (a 3EM-63 csak Gen3). */
  protected readonly generations = computed(() => {
    const type = this.raw().type;
    return isShellyType(type) ? SHELLY_TYPE_GENERATIONS[type] : [];
  });

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Az űrlap teljes értéke a letiltott mezőkkel együtt, reaktívan. */
  private readonly raw = computed(() => {
    this.value();
    return this.form.getRawValue();
  });

  /** A beállítások szerint készülő eszköz: ebből jön az előnézet. */
  protected readonly draft = computed((): Device => {
    const v = this.raw();
    const mac = MAC.test(v.mac) ? v.mac : '000000000000';
    if (v.type === 'fronius-gen24') {
      const f = v.fronius;
      const phases = Number(f.phases) as 1 | 3;
      return {
        id: '',
        name: v.name,
        type: 'fronius-gen24',
        enabled: true,
        fronius: {
          deviceId: f.deviceId,
          phases,
          inverterDeviceId: Number(f.inverterDeviceId),
          hasMeter: f.hasMeter,
          meterDeviceId: Number(f.meterDeviceId),
          hasBattery: f.hasBattery,
        },
        switches: [],
        sensors: [],
      };
    }
    if (v.type === 'tasmota') {
      const t = v.tasmota;
      return {
        id: '',
        name: v.name,
        type: 'tasmota',
        enabled: true,
        tasmota: {
          mac: mac.toUpperCase(),
          topic: t.topic.trim() || defaultTasmotaTopic(mac),
          fullTopic: t.fullTopic,
          groupTopic: t.groupTopic,
          relayCount: Number(t.relayCount),
          hasEnergy: t.hasEnergy,
          sensorCount: Number(t.sensorCount),
          discovery: t.discovery,
          telePeriod: Number(t.telePeriod),
          publishOnChange: t.publishOnChange,
          powerRetain: t.powerRetain,
        },
        switches: range(0, Number(t.relayCount) - 1).map((index) => ({
          index,
          output: false,
          source: 'init',
        })),
        sensors: range(0, Number(t.sensorCount) - 1).map((index) => ({
          index,
          address: '',
          tC: null,
          error: null,
        })),
      };
    }
    const s = v.shelly;
    const type = v.type as ShellyDeviceType;
    const meter = isEnergyMeterType(type);
    const sensorCount = s.addonEnabled && !meter ? Number(s.sensorCount) : 0;
    return {
      id: '',
      name: v.name,
      type,
      enabled: true,
      shelly: {
        generation: s.generation,
        deviceId: MAC.test(v.mac)
          ? shellyDeviceId(type, s.generation, v.mac)
          : `${SHELLY_MODELS[type][s.generation].idPrefix}-<mac>`,
        topicPrefix: s.topicPrefix.trim() || null,
        rpcNtf: s.rpcNtf,
        statusNtf: s.statusNtf,
        enableControl: s.enableControl,
        addon: { enabled: sensorCount > 0, sensorCount },
        ...(meter ? { emProfile: s.emProfile } : {}),
      },
      switches: range(0, SHELLY_SWITCH_COUNT[type] - 1).map((index) => ({
        index,
        output: false,
        source: 'init',
      })),
      sensors: range(0, sensorCount - 1).map((index) => ({
        index,
        address: '',
        tC: null,
        error: null,
      })),
      ...(meter
        ? {
            channels: range(0, SHELLY_CHANNEL_COUNT[type] - 1).map((index) => ({
              index,
              power: 0,
              voltage: 230,
              powerFactor: 1,
              frequency: 50,
              currentOverride: null,
              energyImportWh: 0,
              energyExportWh: 0,
              energyUpdatedAt: '',
            })),
          }
        : {}),
    };
  });

  protected readonly preview = computed(() => {
    const device = this.draft();
    return {
      identity: device.fronius
        ? `${froniusBasePath(device.fronius)}/solar_api/v1/…`
        : (device.shelly?.deviceId ?? device.tasmota?.topic ?? ''),
      topics: deviceTopics(device),
    };
  });

  /** Szerkesztéskor jelezzük, ha a mentés újraindítja az eszközt. */
  protected readonly restarts = computed(() => {
    const device = this.device();
    if (!device) return false;
    const draft = this.draft();
    const layout = (d: Device) =>
      JSON.stringify([
        d.switches.length,
        d.sensors.length,
        d.tasmota?.hasEnergy,
        d.shelly?.addon,
        d.shelly?.emProfile,
        d.fronius,
      ]);
    return layout(device) !== layout(draft);
  });

  private patched = false;

  constructor() {
    // A típushoz nem tartozó csoport letiltva: így nem számít a validációba.
    effect(() => {
      const tasmota = this.isTasmota();
      const fronius = this.isFronius();
      const { shelly, tasmota: group, fronius: froniusGroup, mac } = this.form.controls;
      if (fronius) {
        froniusGroup.enable({ emitEvent: false });
        // Az azonosító felvétel után nem változhat.
        if (this.editing()) froniusGroup.controls.deviceId.disable({ emitEvent: false });
        mac.disable({ emitEvent: false });
      } else {
        froniusGroup.disable({ emitEvent: false });
        if (!this.editing()) mac.enable({ emitEvent: false });
      }
      if (tasmota || fronius) {
        shelly.disable({ emitEvent: false });
        if (tasmota) group.enable({ emitEvent: false });
        else group.disable({ emitEvent: false });
      } else {
        group.disable({ emitEvent: false });
        shelly.enable({ emitEvent: false });
        // A generáció az azonosító része: szerkesztéskor nem változhat.
        if (this.editing()) shelly.controls.generation.disable({ emitEvent: false });
      }
    });

    // A típushoz nem választható generáció helyett az első választható lép.
    effect(() => {
      const generations = this.generations();
      const control = this.form.controls.shelly.controls.generation;
      if (generations.length > 0 && !generations.includes(control.value)) {
        control.setValue(generations[0]);
      }
    });

    // Szerkesztéskor az űrlap egyszer, a betöltött eszközzel töltődik ki.
    effect(() => {
      const device = this.device();
      if (!device || this.patched) return;
      this.patched = true;
      this.fill(device);
    });
  }

  /** A generáció terméknév a kiválasztott Shelly típussal, pl. „Shelly 1PM Gen3”. */
  protected generationName(generation: ShellyGeneration): string {
    const type = this.raw().type;
    return isShellyType(type) ? SHELLY_MODELS[type][generation].name : '';
  }

  protected newMac(): void {
    this.form.controls.mac.setValue(randomMac());
  }

  protected invalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.touched && control.invalid;
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const id = this.id();
    // Egyfázisú eszköznél a fázis is megy; háromfázisúnál nem adható meg.
    const phase = this.singlePhase() ? { phase: this.form.controls.phase.value } : {};
    const request = id
      ? this.api.updateDevice(id, { ...this.updateRequest(), ...phase })
      : this.api.createDevice({ ...this.createRequest(), ...phase });

    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: (device) => {
        this.store.upsert(device);
        void this.router.navigate(['/devices', device.id]);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.busy.set(false);
      },
    });
  }

  private createRequest(): CreateDeviceRequest {
    const v = this.form.getRawValue();
    const name = v.name.trim();
    if (v.type === 'fronius-gen24') {
      return {
        name,
        type: 'fronius-gen24',
        enabled: v.enabled,
        fronius: { deviceId: v.fronius.deviceId.trim(), ...this.froniusFields() },
      };
    }
    if (v.type === 'tasmota') {
      return {
        name,
        type: 'tasmota',
        enabled: v.enabled,
        tasmota: { mac: v.mac, ...this.tasmotaFields() } as CreateDeviceRequest['tasmota'],
      };
    }
    return {
      name,
      type: v.type,
      enabled: v.enabled,
      shelly: { generation: v.shelly.generation, mac: v.mac, ...this.shellyFields() },
    };
  }

  private updateRequest(): UpdateDeviceRequest {
    const v = this.form.getRawValue();
    const name = v.name.trim();
    if (v.type === 'fronius-gen24') return { name, fronius: this.froniusFields() };
    return v.type === 'tasmota'
      ? { name, tasmota: this.tasmotaFields() }
      : { name, shelly: this.shellyFields() };
  }

  private froniusFields() {
    const f = this.form.controls.fronius.getRawValue();
    return {
      phases: Number(f.phases) as 1 | 3,
      hasMeter: f.hasMeter,
      hasBattery: f.hasBattery,
      inverterDeviceId: Number(f.inverterDeviceId),
      meterDeviceId: Number(f.meterDeviceId),
    };
  }

  private shellyFields() {
    const s = this.form.controls.shelly.getRawValue();
    const common = {
      topicPrefix: s.topicPrefix.trim() || null,
      rpcNtf: s.rpcNtf,
      statusNtf: s.statusNtf,
      enableControl: s.enableControl,
    };
    if (this.isMeter()) return { ...common, emProfile: s.emProfile };
    return {
      ...common,
      addon: {
        enabled: s.addonEnabled,
        sensorCount: s.addonEnabled ? Number(s.sensorCount) : 0,
      },
    };
  }

  private tasmotaFields() {
    const t = this.form.controls.tasmota.getRawValue();
    return {
      ...(t.topic.trim() ? { topic: t.topic.trim() } : {}),
      fullTopic: t.fullTopic.trim(),
      groupTopic: t.groupTopic.trim(),
      relayCount: Number(t.relayCount),
      hasEnergy: t.hasEnergy,
      sensorCount: Number(t.sensorCount),
      telePeriod: Number(t.telePeriod),
      publishOnChange: t.publishOnChange,
      powerRetain: t.powerRetain,
      discovery: t.discovery,
    };
  }

  private fill(device: Device): void {
    const common = {
      type: device.type,
      name: device.name,
      enabled: device.enabled,
      phase: device.phase ?? 'L1',
    };
    if (device.fronius) {
      this.form.patchValue({ ...common, fronius: { ...device.fronius } });
      this.form.controls.fronius.controls.deviceId.disable();
    } else if (device.tasmota) {
      const t = device.tasmota;
      this.form.patchValue({
        ...common,
        mac: t.mac.toLowerCase(),
        tasmota: {
          topic: t.topic,
          fullTopic: t.fullTopic,
          groupTopic: t.groupTopic,
          relayCount: t.relayCount,
          hasEnergy: t.hasEnergy,
          sensorCount: t.sensorCount,
          telePeriod: t.telePeriod,
          publishOnChange: t.publishOnChange,
          powerRetain: t.powerRetain,
          discovery: t.discovery,
        },
      });
    } else if (device.shelly) {
      const s = device.shelly;
      this.form.patchValue({
        ...common,
        mac: s.deviceId.split('-').at(-1) ?? '',
        shelly: {
          generation: s.generation,
          topicPrefix: s.topicPrefix ?? '',
          rpcNtf: s.rpcNtf,
          statusNtf: s.statusNtf,
          enableControl: s.enableControl,
          addonEnabled: s.addon.enabled,
          sensorCount: s.addon.enabled ? s.addon.sensorCount : 1,
          emProfile: s.emProfile ?? 'triphase',
        },
      });
      this.form.controls.shelly.controls.generation.disable();
    }
    // Az azonosítót meghatározó mezők felvétel után nem változhatnak.
    this.form.controls.type.disable();
    this.form.controls.mac.disable();
    this.form.controls.enabled.disable();
  }
}
