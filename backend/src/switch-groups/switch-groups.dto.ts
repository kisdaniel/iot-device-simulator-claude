import {
  GROUP_NAME_MAX,
  MQTT_GROUP_NAME_MAX,
  MQTT_GROUP_NAME_PATTERN,
  type SwitchGroupMember,
  type SwitchGroupRequest,
} from '@iot-sim/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SwitchGroupMemberDto implements SwitchGroupMember {
  @IsString()
  @IsNotEmpty({ message: 'az eszköz azonosítója kötelező' })
  deviceId: string;

  @IsInt({ message: 'a kapcsoló sorszáma nemnegatív egész szám' })
  @Min(0)
  switchIndex: number;
}

/** POST és PUT /api/switch-groups törzse. */
export class SwitchGroupRequestDto implements SwitchGroupRequest {
  @Transform(trim)
  @IsString({ message: 'a megnevezés kötelező' })
  @IsNotEmpty({ message: 'a megnevezés kötelező' })
  @MaxLength(GROUP_NAME_MAX, {
    message: `a megnevezés legfeljebb ${GROUP_NAME_MAX} karakter`,
  })
  name: string;

  /** Üresen vagy elhagyva a megnevezésből képződik. */
  @Transform(trim)
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString()
  @MaxLength(MQTT_GROUP_NAME_MAX, {
    message: `az MQTT-csoportnév legfeljebb ${MQTT_GROUP_NAME_MAX} karakter`,
  })
  @Matches(MQTT_GROUP_NAME_PATTERN, {
    message:
      'az MQTT-csoportnév csak az angol ábécé betűit, számokat és kötőjelet tartalmazhat',
  })
  mqttName?: string | null;

  @IsArray({ message: 'a tagok listája kötelező (lehet üres)' })
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SwitchGroupMemberDto)
  members: SwitchGroupMemberDto[];
}
