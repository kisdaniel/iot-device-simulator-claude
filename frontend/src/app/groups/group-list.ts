import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SwitchGroup } from '@iot-sim/shared';
import { Api, errorMessage } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { memberKey, memberLabel } from './group-labels';

/** A kapcsolócsoportok listája: szerkesztés, törlés, alul középen új csoport. */
@Component({
  selector: 'app-group-list',
  imports: [RouterLink],
  templateUrl: './group-list.html',
})
export class GroupList {
  private readonly api = inject(Api);
  private readonly store = inject(DeviceStore);

  protected readonly groups = signal<SwitchGroup[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly devices = computed(() => new Map(this.store.devices().map((d) => [d.id, d])));
  protected readonly memberLabel = memberLabel;
  protected readonly memberKey = memberKey;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.api.switchGroups().subscribe({
      next: (groups) => {
        this.groups.set(groups);
        this.error.set(null);
      },
      error: (err) => this.error.set(errorMessage(err)),
    });
  }

  protected remove(group: SwitchGroup): void {
    if (!confirm(`Biztosan törlöd a csoportot: ${group.name}? A kapcsolókat nem érinti.`)) return;
    this.api.deleteSwitchGroup(group.id).subscribe({
      next: () => this.groups.update((list) => list?.filter((g) => g.id !== group.id) ?? null),
      error: (err) => this.error.set(errorMessage(err)),
    });
  }
}
