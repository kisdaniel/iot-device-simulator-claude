import { Component, computed, inject, input, signal } from '@angular/core';
import {
  type DeviceView,
  INVERTER_BATTERY_MAX,
  INVERTER_PV_MAX,
  type SetInverterRequest,
} from '@iot-sim/shared';
import { Api, errorMessage } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { formatEnergy, formatNumber } from './meter-values';

type Field = 'pvPower' | 'batteryPower' | 'soc' | 'energyTotalWh';

const FIELDS: Record<Field, { min: number; max: number; message: string }> = {
  pvPower: {
    min: 0,
    max: INVERTER_PV_MAX,
    message: `A napelem teljesítménye 0 és ${INVERTER_PV_MAX} W közötti`,
  },
  batteryPower: {
    min: -INVERTER_BATTERY_MAX,
    max: INVERTER_BATTERY_MAX,
    message: `Az akku teljesítménye −${INVERTER_BATTERY_MAX} és ${INVERTER_BATTERY_MAX} W közötti`,
  },
  soc: { min: 0, max: 100, message: 'A töltöttség 0 és 100 % közötti' },
  energyTotalWh: { min: 0, max: 1e12, message: 'A számláló nem lehet negatív' },
};

/**
 * Fronius GEN24 inverter: napelemes termelés, akkuteljesítmény és töltöttség,
 * fázisfeszültségek; a számolt AC teljesítmény, a hálózat és a fogyasztás.
 */
@Component({
  selector: 'app-inverter-editor',
  templateUrl: './inverter-editor.html',
})
export class InverterEditor {
  private readonly api = inject(Api);
  private readonly store = inject(DeviceStore);

  readonly device = input.required<DeviceView>();
  readonly now = input.required<number>();

  protected readonly inverter = computed(() => this.device().inverter!);
  protected readonly config = computed(() => this.device().fronius!);
  /** Az inverter AC teljesítménye a szerver modellje szerint: napelem + akku, veszteség nélkül. */
  protected readonly ac = computed(
    () => this.inverter().pvPower + (this.config().hasBattery ? this.inverter().batteryPower : 0),
  );
  protected readonly grid = computed(() =>
    this.config().hasMeter
      ? (this.device().channels ?? []).reduce((sum, c) => sum + c.power, 0)
      : null,
  );
  protected readonly load = computed(() => {
    const grid = this.grid();
    return grid === null ? null : grid + this.ac();
  });
  protected readonly energy = computed(() => {
    const inverter = this.inverter();
    const elapsed = Math.max(0, this.now() - Date.parse(inverter.energyUpdatedAt));
    return inverter.energyTotalWh + (Math.max(0, this.ac()) * elapsed) / 3_600_000;
  });
  protected readonly phases = computed(() => (this.config().phases === 3 ? [0, 1, 2] : [0]));

  protected readonly invalid = signal<Partial<Record<string, string>>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly formatNumber = formatNumber;
  protected readonly formatEnergy = formatEnergy;
  protected readonly pvMax = INVERTER_PV_MAX;
  protected readonly batteryMax = INVERTER_BATTERY_MAX;

  protected fieldId(field: string): string {
    return `inv-${this.device().id}-${field}`;
  }

  protected commit(field: Field, event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim().replace(',', '.');
    if (field === 'energyTotalWh' && raw === '') return this.clear(field);
    const value = Number(raw);
    const spec = FIELDS[field];
    if (raw === '' || !Number.isFinite(value) || value < spec.min || value > spec.max) {
      this.invalid.update((m) => ({ ...m, [field]: spec.message }));
      return;
    }
    this.clear(field);
    if (field === 'energyTotalWh') input.value = '';
    else if (value === this.inverter()[field]) return;
    this.send({ [field]: value });
  }

  protected commitVoltage(index: number, event: Event): void {
    const raw = (event.target as HTMLInputElement).value.trim().replace(',', '.');
    const value = Number(raw);
    const key = `voltage${index}`;
    if (raw === '' || !Number.isFinite(value) || value < 0 || value > 300) {
      this.invalid.update((m) => ({ ...m, [key]: 'A feszültség 0 és 300 V közötti' }));
      return;
    }
    this.clear(key);
    const voltages = [...this.inverter().voltages] as [number, number, number];
    if (voltages[index] === value) return;
    voltages[index] = value;
    this.send({ voltages });
  }

  private send(patch: SetInverterRequest): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.setInverter(this.device().id, patch).subscribe({
      next: (view) => {
        this.store.upsert(view);
        this.busy.set(false);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.busy.set(false);
      },
    });
  }

  private clear(key: string): void {
    this.invalid.update((m) => {
      const next = { ...m };
      delete next[key];
      return next;
    });
  }
}
