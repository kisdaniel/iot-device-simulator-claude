import { Component, computed, inject, input, signal } from '@angular/core';
import {
  CHANNEL_POWER_MAX,
  type DeviceView,
  type EnergyChannelState,
  type SetChannelRequest,
} from '@iot-sim/shared';
import { Api, errorMessage } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { channelComponents, channelLabel } from './device-labels';
import { channelValues, formatEnergy, formatNumber } from './meter-values';

type Field = 'power' | 'voltage' | 'powerFactor' | 'energyImportWh' | 'energyExportWh';

const FIELDS: Record<Field, { min: number; max: number; message: string }> = {
  power: {
    min: -CHANNEL_POWER_MAX,
    max: CHANNEL_POWER_MAX,
    message: `A teljesítmény −${CHANNEL_POWER_MAX} és ${CHANNEL_POWER_MAX} W közötti`,
  },
  voltage: { min: 0, max: 300, message: 'A feszültség 0 és 300 V közötti' },
  powerFactor: { min: 0, max: 1, message: 'A teljesítménytényező 0 és 1 közötti' },
  energyImportWh: { min: 0, max: 1e12, message: 'A számláló nem lehet negatív' },
  energyExportWh: { min: 0, max: 1e12, message: 'A számláló nem lehet negatív' },
};

/**
 * Energiamérő csatornái (Shelly 3EM-63): fázisonként előjeles teljesítmény
 * (+ vételezés, − visszatáplálás), feszültség, teljesítménytényező és a két számláló.
 * A mező Enterre vagy elhagyásakor küld; érvénytelen értéknél nem megy ki üzenet.
 */
@Component({
  selector: 'app-channel-editor',
  templateUrl: './channel-editor.html',
})
export class ChannelEditor {
  private readonly api = inject(Api);
  private readonly store = inject(DeviceStore);

  readonly device = input.required<DeviceView>();
  /** A pillanat (ms), amelyre a számlálókat léptetjük; a szülő másodpercenként frissíti. */
  readonly now = input.required<number>();

  protected readonly rows = computed(() =>
    (this.device().channels ?? []).map((state) => ({
      state,
      label: channelLabel(this.device(), state.index),
      values: channelValues(state, this.now()),
    })),
  );
  protected readonly total = computed(() =>
    this.rows().reduce(
      (sum, row) => ({
        power: sum.power + row.state.power,
        energyImport: sum.energyImport + row.values.energyImport,
        energyExport: sum.energyExport + row.values.energyExport,
      }),
      { power: 0, energyImport: 0, energyExport: 0 },
    ),
  );
  protected readonly components = computed(() => {
    const c = channelComponents(this.device());
    return [...c.power, ...c.data].join(', ');
  });
  protected readonly invalid = signal<Partial<Record<string, string>>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly formatEnergy = formatEnergy;
  protected readonly formatNumber = formatNumber;
  protected readonly powerMax = CHANNEL_POWER_MAX;

  protected fieldId(index: number, field: string): string {
    return `ch-${this.device().id}-${index}-${field}`;
  }

  protected commit(state: EnergyChannelState, field: Field, event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim().replace(',', '.');
    const key = this.fieldId(state.index, field);
    const counter = field === 'energyImportWh' || field === 'energyExportWh';
    // A számlálómező üresen marad; csak kitöltve küld, utána újra kiürül.
    if (counter && raw === '') return this.clear(key);
    const value = Number(raw);
    const spec = FIELDS[field];
    if (raw === '' || !Number.isFinite(value) || value < spec.min || value > spec.max) {
      this.invalid.update((m) => ({ ...m, [key]: spec.message }));
      return;
    }
    this.clear(key);
    if (counter) input.value = '';
    else if (value === state[field]) return;
    this.send(state.index, { [field]: value });
  }

  /** Előjelváltás: vételezés ↔ visszatáplálás ugyanazzal a teljesítménnyel. */
  protected flip(state: EnergyChannelState): void {
    if (state.power !== 0) this.send(state.index, { power: -state.power });
  }

  protected reset(state: EnergyChannelState): void {
    this.run(this.api.resetChannel(this.device().id, state.index));
  }

  private send(index: number, patch: SetChannelRequest): void {
    this.run(this.api.setChannel(this.device().id, index, patch));
  }

  private run(request: ReturnType<Api['setChannel']>): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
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
