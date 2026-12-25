import { PHASE_IDS, type PhaseId } from '@iot-sim/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
  Validate,
} from 'class-validator';

/** A fázis-hozzárendelés minden értéke L1, L2 vagy L3. */
@ValidatorConstraint({ name: 'phaseMap' })
class PhaseMapConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === 'object' &&
      value !== null &&
      Object.values(value).every((v) => PHASE_IDS.includes(v as PhaseId))
    );
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property}: minden érték L1, L2 vagy L3 lehet`;
  }
}

export class EnergyMonitorMqttDto {
  @ApiProperty({ example: 'mqtt://mosquitto:1883' })
  @IsString()
  @Matches(/^mqtts?:\/\/[^\s/]+\/?$/, {
    message: 'a broker címe mqtt://host:port vagy mqtts://host:port alakú',
  })
  url: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(128)
  username?: string | null;
}

export class EnergyMonitorOptionsDto {
  @ApiPropertyOptional({
    type: [String],
    description: 'Elhagyva minden eszköz',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids?: string[];

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'A hálózati mérő eszköze; elhagyva automatikus, null: nincs (szigetüzem)',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  gridId?: string | null;

  @ApiPropertyOptional({
    description:
      'Egyfázisú mérők fázisa: <eszköz-id>:<sorszám>, ill. <eszköz-id>:inverter → L1|L2|L3',
    example: { 'a1b2:0': 'L2' },
  })
  @IsOptional()
  @IsObject()
  @Validate(PhaseMapConstraint)
  phases?: Record<string, PhaseId>;

  @ApiProperty({ type: EnergyMonitorMqttDto })
  @ValidateNested()
  @Type(() => EnergyMonitorMqttDto)
  mqtt: EnergyMonitorMqttDto;

  @ApiProperty({
    example: 'http://simulator:3000',
    description: 'A szimulátor címe a Fronius Solar API-hoz',
  })
  @IsString()
  @Matches(/^https?:\/\/[^\s/]+(\/[^\s]*)?$/, {
    message: 'a szimulátor címe http://host:port alakú',
  })
  simulatorUrl: string;
}
