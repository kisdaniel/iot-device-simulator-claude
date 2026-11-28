import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  GROUP_NAME_MAX,
  MQTT_GROUP_NAME_MAX,
  MQTT_GROUP_NAME_PATTERN,
  mqttGroupName,
  type SwitchGroupMember,
} from '@iot-sim/shared';
import { Api, errorMessage } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { switchLabel } from '../devices/device-labels';
import { memberKey, memberLabel } from './group-labels';

/** Egy választható kapcsoló a hozzáadás listájában. */
interface SwitchOption {
  key: string;
  member: SwitchGroupMember;
  label: string;
}

/**
 * Csoport létrehozása és szerkesztése: megnevezés, MQTT-csoportnév (üresen a
 * megnevezésből képződik) és a tagok listája hozzáadással és törléssel.
 */
@Component({
  selector: 'app-group-form',
  imports: [RouterLink],
  templateUrl: './group-form.html',
})
export class GroupForm {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly store = inject(DeviceStore);

  /** Az útvonal :id paramétere; nincs: új csoport. */
  readonly id = input<string>();

  protected readonly name = signal('');
  protected readonly mqttName = signal('');
  protected readonly members = signal<SwitchGroupMember[]>([]);
  protected readonly selected = signal('');
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly nameMax = GROUP_NAME_MAX;
  protected readonly mqttMax = MQTT_GROUP_NAME_MAX;

  protected readonly devices = computed(() => new Map(this.store.devices().map((d) => [d.id, d])));
  protected readonly memberLabel = memberLabel;
  protected readonly memberKey = memberKey;

  protected readonly nameError = computed(() => {
    const name = this.name().trim();
    if (!name) return 'A megnevezés kötelező.';
    if (name.length > GROUP_NAME_MAX) return `Legfeljebb ${GROUP_NAME_MAX} karakter.`;
    return null;
  });
  protected readonly mqttError = computed(() => {
    const value = this.mqttName().trim();
    if (!value) return null;
    if (value.length > MQTT_GROUP_NAME_MAX) return `Legfeljebb ${MQTT_GROUP_NAME_MAX} karakter.`;
    if (!MQTT_GROUP_NAME_PATTERN.test(value)) {
      return 'Csak az angol ábécé betűi, számok és kötőjel.';
    }
    return null;
  });
  /** Üres MQTT-névnél ezt képzi a szerver (foglaltság esetén sorszámmal). */
  protected readonly derivedMqttName = computed(() => mqttGroupName(this.name()));

  /** A még nem hozzáadott kapcsolók, eszközönként. */
  protected readonly options = computed<SwitchOption[]>(() => {
    const taken = new Set(this.members().map(memberKey));
    return this.store.devices().flatMap((device) =>
      device.switches
        .map((s) => ({ deviceId: device.id, switchIndex: s.index }))
        .filter((member) => !taken.has(memberKey(member)))
        .map((member) => ({
          key: memberKey(member),
          member,
          label: `${device.name} · ${switchLabel(device, member.switchIndex)}`,
        })),
    );
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (!id) {
        this.loaded.set(true);
        return;
      }
      this.api.switchGroup(id).subscribe({
        next: (group) => {
          this.name.set(group.name);
          this.mqttName.set(group.mqttName);
          this.members.set(group.members);
          this.loaded.set(true);
        },
        error: (err) => this.error.set(errorMessage(err)),
      });
    });
  }

  protected setName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected setMqttName(event: Event): void {
    this.mqttName.set((event.target as HTMLInputElement).value);
  }

  protected select(event: Event): void {
    this.selected.set((event.target as HTMLSelectElement).value);
  }

  protected add(): void {
    const option = this.options().find((o) => o.key === this.selected());
    if (!option) return;
    this.members.update((list) => [...list, option.member]);
    this.selected.set('');
  }

  protected removeMember(member: SwitchGroupMember): void {
    this.members.update((list) => list.filter((m) => memberKey(m) !== memberKey(member)));
  }

  protected submit(): void {
    this.submitted.set(true);
    if (this.nameError() || this.mqttError()) return;
    const body = {
      name: this.name().trim(),
      mqttName: this.mqttName().trim() || null,
      members: this.members(),
    };
    const id = this.id();
    this.saving.set(true);
    this.error.set(null);
    (id ? this.api.updateSwitchGroup(id, body) : this.api.createSwitchGroup(body)).subscribe({
      next: () => {
        this.saving.set(false);
        void this.router.navigate(['/groups']);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(errorMessage(err));
      },
    });
  }
}
