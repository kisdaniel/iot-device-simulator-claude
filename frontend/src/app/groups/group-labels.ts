import type { DeviceView, SwitchGroupMember } from '@iot-sim/shared';
import { switchLabel } from '../devices/device-labels';

/** Egy csoporttag megjelenítése: eszköz neve és a kapcsoló („Bojler · Kimenet 2”). */
export function memberLabel(
  devices: ReadonlyMap<string, DeviceView>,
  member: SwitchGroupMember,
): string {
  const device = devices.get(member.deviceId);
  if (!device) return `Törölt eszköz · ${member.switchIndex + 1}. kapcsoló`;
  return `${device.name} · ${switchLabel(device, member.switchIndex)}`;
}

export function memberKey(member: SwitchGroupMember): string {
  return `${member.deviceId}:${member.switchIndex}`;
}
