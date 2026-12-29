import {
  PHASE_IDS,
  type PhaseId,
  CHANNEL_POWER_MAX,
  type DeviceType,
  FRONIUS_DEVICE_ID_PATTERN,
  INVERTER_BATTERY_MAX,
  INVERTER_PV_MAX,
  SHELLY_ADDON_MAX_SENSORS,
  SHELLY_EM_PROFILES,
  type ShellyEmProfile,
  SHELLY_DEVICE_TYPES,
  SHELLY_GENERATIONS,
  type ShellyGeneration,
  TASMOTA_DEFAULTS,
  TASMOTA_MAX_RELAYS,
  TASMOTA_MAX_SENSORS,
  TASMOTA_TELEPERIOD_MAX,
  TASMOTA_TELEPERIOD_MIN,
  TEMPERATURE_MAX_C,
  TEMPERATURE_MIN_C,
  type TemperatureError,
} from '@iot-sim/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** MQTT topic-előtag: helyettesítő, szóköz és a két végén perjel nélkül. */
export const TOPIC_PREFIX = /^(?!\/)[^\s#+]*[^\s#+/]$/;
export const TOPIC_PREFIX_MESSAGE =
  'a topic-előtag nem tartalmazhat szóközt, # vagy + jelet, és nem kezdődhet vagy végződhet perjellel';

export class AddonDto {
  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ minimum: 0, maximum: SHELLY_ADDON_MAX_SENSORS, example: 1 })
  @IsInt({ message: 'a hőmérők száma egész szám' })
  @Min(0)
  @Max(SHELLY_ADDON_MAX_SENSORS)
  sensorCount: number;
}

export class CreateShellyDto {
  @ApiProperty({ enum: SHELLY_GENERATIONS, example: 3 })
  @IsIn(SHELLY_GENERATIONS, { message: 'a generáció 2, 3 vagy 4 lehet' })
  generation: ShellyGeneration;

  @ApiPropertyOptional({
    example: 'a8032abe54dc',
    description: '12 hex jegy; elhagyva véletlen',
  })
  @IsOptional()
  @Matches(/^[0-9a-fA-F]{12}$/, { message: 'a MAC-cím 12 hexadecimális jegy' })
  mac?: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'elhagyva az eszközazonosító',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(TOPIC_PREFIX, { message: TOPIC_PREFIX_MESSAGE })
  topicPrefix?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  rpcNtf?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  statusNtf?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  enableControl?: boolean;

  @ApiPropertyOptional({
    type: AddonDto,
    description: 'Add-on DS18B20 hőmérőkkel (1–5)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddonDto)
  addon?: AddonDto;

  @ApiPropertyOptional({
    enum: SHELLY_EM_PROFILES,
    description:
      'Csak Shelly 3EM-63: triphase (em:0, emdata:0) vagy monophase (em1:0..2)',
  })
  @IsOptional()
  @IsIn(SHELLY_EM_PROFILES, {
    message: 'a mérőprofil triphase vagy monophase lehet',
  })
  emProfile?: ShellyEmProfile;
}

export const DEVICE_TYPES: readonly DeviceType[] = [
  ...SHELLY_DEVICE_TYPES,
  'tasmota',
  'fronius-gen24',
];

export const FRONIUS_DEVICE_ID_MESSAGE =
  'a Fronius azonosító kisbetűkből, számokból és kötőjelből áll (legfeljebb 63 karakter)';

/** A Fronius módosítható beállításai (az azonosító kivételével). */
export class UpdateFroniusDto {
  @ApiPropertyOptional({ enum: [1, 3], description: 'Symo: 3, Primo: 1' })
  @IsOptional()
  @IsIn([1, 3], { message: 'a fázisszám 1 vagy 3 lehet' })
  phases?: 1 | 3;

  @ApiPropertyOptional({
    description: 'A Solar API-beli inverterazonosító',
    example: 1,
  })
  @IsOptional()
  @IsInt({ message: 'az inverterazonosító egész szám' })
  @Min(0)
  @Max(99)
  inverterDeviceId?: number;

  @ApiPropertyOptional({ description: 'Smart Meter a betáplálási ponton' })
  @IsOptional()
  @IsBoolean()
  hasMeter?: boolean;

  @ApiPropertyOptional({ description: 'A Smart Meter azonosítója', example: 0 })
  @IsOptional()
  @IsInt({ message: 'a mérőazonosító egész szám' })
  @Min(0)
  @Max(99)
  meterDeviceId?: number;

  @ApiPropertyOptional({ description: 'Akkumulátor (GEN24 Plus)' })
  @IsOptional()
  @IsBoolean()
  hasBattery?: boolean;
}

export class CreateFroniusDto extends UpdateFroniusDto {
  @ApiPropertyOptional({
    description:
      'Az útvonal-azonosító (/api/fronius/<deviceId>); elhagyva gen24-<6 hex jegy>',
    example: 'gen24-a1b2c3',
  })
  @IsOptional()
  @IsString()
  @Matches(FRONIUS_DEVICE_ID_PATTERN, { message: FRONIUS_DEVICE_ID_MESSAGE })
  deviceId?: string;
}

/** Tasmota topic és csoporttopic: perjel, helyettesítő és szóköz nélkül. */
export const TASMOTA_TOPIC = /^[^\s#+/]+$/;
export const TASMOTA_TOPIC_MESSAGE =
  'a topic nem tartalmazhat perjelet, szóközt, # vagy + jelet';
/** FullTopic: a %prefix% és a %topic% jelölő is kell, különben a parancs- és állapottopic összemosódik. */
export const FULL_TOPIC = /^(?=.*%prefix%)(?=.*%topic%)[^\s#+]+$/;
export const FULL_TOPIC_MESSAGE =
  'a FullTopic tartalmazza a %prefix% és a %topic% jelölőt, szóköz, # és + nélkül';

class TasmotaFieldsDto {
  @ApiPropertyOptional({
    example: 'tasmota_BE54DC',
    description: 'elhagyva tasmota_<MAC vége>',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(TASMOTA_TOPIC, { message: TASMOTA_TOPIC_MESSAGE })
  topic?: string;

  @ApiPropertyOptional({ example: TASMOTA_DEFAULTS.fullTopic })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(FULL_TOPIC, { message: FULL_TOPIC_MESSAGE })
  fullTopic?: string;

  @ApiPropertyOptional({ example: TASMOTA_DEFAULTS.groupTopic })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(TASMOTA_TOPIC, { message: TASMOTA_TOPIC_MESSAGE })
  groupTopic?: string;

  @ApiPropertyOptional({ example: TASMOTA_DEFAULTS.telePeriod })
  @IsOptional()
  @IsInt({ message: 'a TelePeriod egész szám (mp)' })
  @Min(TASMOTA_TELEPERIOD_MIN)
  @Max(TASMOTA_TELEPERIOD_MAX)
  telePeriod?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  publishOnChange?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  powerRetain?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'Tasmota discovery: megőrzött felfedezési üzenet a Home Assistant számára',
  })
  @IsOptional()
  @IsBoolean()
  discovery?: boolean;
}

export class CreateTasmotaDto extends TasmotaFieldsDto {
  @ApiPropertyOptional({
    example: 'a8032abe54dc',
    description: '12 hex jegy; elhagyva véletlen',
  })
  @IsOptional()
  @Matches(/^[0-9a-fA-F]{12}$/, { message: 'a MAC-cím 12 hexadecimális jegy' })
  mac?: string;

  @ApiProperty({ minimum: 1, maximum: TASMOTA_MAX_RELAYS, example: 1 })
  @IsInt({ message: 'a relék száma egész szám' })
  @Min(1)
  @Max(TASMOTA_MAX_RELAYS)
  relayCount: number;

  @ApiProperty({ example: true })
  @IsBoolean()
  hasEnergy: boolean;

  @ApiProperty({ minimum: 0, maximum: TASMOTA_MAX_SENSORS, example: 0 })
  @IsInt({ message: 'a hőmérők száma egész szám' })
  @Min(0)
  @Max(TASMOTA_MAX_SENSORS)
  sensorCount: number;
}

export class UpdateTasmotaDto extends TasmotaFieldsDto {
  @ApiPropertyOptional({ minimum: 1, maximum: TASMOTA_MAX_RELAYS })
  @IsOptional()
  @IsInt({ message: 'a relék száma egész szám' })
  @Min(1)
  @Max(TASMOTA_MAX_RELAYS)
  relayCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hasEnergy?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: TASMOTA_MAX_SENSORS })
  @IsOptional()
  @IsInt({ message: 'a hőmérők száma egész szám' })
  @Min(0)
  @Max(TASMOTA_MAX_SENSORS)
  sensorCount?: number;
}

export class CreateDeviceDto {
  @ApiProperty({ example: 'Bojler' })
  @IsString()
  @IsNotEmpty({ message: 'a név nem lehet üres' })
  @MaxLength(64)
  name: string;

  @ApiProperty({ enum: DEVICE_TYPES })
  @IsIn(DEVICE_TYPES, {
    message: 'a típus shelly-1pm, shelly-2pm vagy tasmota lehet',
  })
  type: DeviceType;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    type: CreateShellyDto,
    description: 'Shelly típusnál kötelező',
  })
  @ValidateIf(
    (o: CreateDeviceDto) => o.type !== 'tasmota' && o.type !== 'fronius-gen24',
  )
  @IsDefined({ message: 'a shelly beállítás kötelező' })
  @ValidateNested()
  @Type(() => CreateShellyDto)
  shelly?: CreateShellyDto;

  @ApiPropertyOptional({
    type: () => CreateTasmotaDto,
    description: 'Tasmota típusnál kötelező',
  })
  @ValidateIf((o: CreateDeviceDto) => o.type === 'tasmota')
  @IsDefined({ message: 'a tasmota beállítás kötelező' })
  @ValidateNested()
  @Type(() => CreateTasmotaDto)
  tasmota?: CreateTasmotaDto;

  @ApiPropertyOptional({
    type: CreateFroniusDto,
    description: 'Fronius GEN24 esetén; elhagyva alapértékek',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateFroniusDto)
  fronius?: CreateFroniusDto;

  @ApiPropertyOptional({
    enum: PHASE_IDS,
    description:
      'Egyfázisú eszköznél a ház fázisa (alap: L1); háromfázisúnál nem adható meg',
  })
  @IsOptional()
  @IsIn(PHASE_IDS, { message: 'a fázis L1, L2 vagy L3 lehet' })
  phase?: PhaseId;
}

export class UpdateShellyDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'null vagy üres: az azonosító',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(/^$|^(?!\/)[^\s#+]*[^\s#+/]$/, { message: TOPIC_PREFIX_MESSAGE })
  topicPrefix?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  rpcNtf?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  statusNtf?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enableControl?: boolean;

  @ApiPropertyOptional({
    type: AddonDto,
    description: 'Add-on DS18B20 hőmérőkkel (1–5)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddonDto)
  addon?: AddonDto;

  @ApiPropertyOptional({
    enum: SHELLY_EM_PROFILES,
    description:
      'Csak Shelly 3EM-63: triphase (em:0, emdata:0) vagy monophase (em1:0..2)',
  })
  @IsOptional()
  @IsIn(SHELLY_EM_PROFILES, {
    message: 'a mérőprofil triphase vagy monophase lehet',
  })
  emProfile?: ShellyEmProfile;
}

export class UpdateDeviceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'a név nem lehet üres' })
  @MaxLength(64)
  name?: string;

  @ApiPropertyOptional({ type: UpdateShellyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateShellyDto)
  shelly?: UpdateShellyDto;

  @ApiPropertyOptional({ type: UpdateTasmotaDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateTasmotaDto)
  tasmota?: UpdateTasmotaDto;

  @ApiPropertyOptional({ type: UpdateFroniusDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateFroniusDto)
  fronius?: UpdateFroniusDto;

  @ApiPropertyOptional({
    enum: PHASE_IDS,
    description:
      'Egyfázisú eszköznél a ház fázisa (alap: L1); háromfázisúnál nem adható meg',
  })
  @IsOptional()
  @IsIn(PHASE_IDS, { message: 'a fázis L1, L2 vagy L3 lehet' })
  phase?: PhaseId;
}

export class SetSwitchDto {
  @ApiProperty()
  @IsBoolean()
  output: boolean;
}

/** A mérő állítható mezői; csak a megadottak változnak. */
export class SetMeterDto {
  @ApiPropertyOptional({
    description: 'W, a terhelés bekapcsolt kimenetnél',
    example: 1200,
  })
  @IsOptional()
  @IsNumber({}, { message: 'a terhelés szám (W)' })
  @Min(0)
  @Max(10_000)
  loadPower?: number;

  @ApiPropertyOptional({ description: 'V', example: 230 })
  @IsOptional()
  @IsNumber({}, { message: 'a feszültség szám (V)' })
  @Min(0)
  @Max(300)
  voltage?: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'A; null: a terhelésből és a feszültségből számolt',
  })
  @IsOptional()
  @IsNumber({}, { message: 'az áramerősség szám (A)' })
  @Min(0)
  @Max(100)
  currentOverride?: number | null;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber({}, { message: 'a teljesítménytényező szám' })
  @Min(0)
  @Max(1)
  powerFactor?: number;

  @ApiPropertyOptional({ description: 'Hz', example: 50 })
  @IsOptional()
  @IsNumber({}, { message: 'a frekvencia szám (Hz)' })
  @Min(45)
  @Max(65)
  frequency?: number;

  @ApiPropertyOptional({ description: 'Wh, a számláló új értéke' })
  @IsOptional()
  @IsNumber({}, { message: 'a számláló értéke szám (Wh)' })
  @Min(0)
  @Max(1e12)
  energyTotalWh?: number;
}

export class SetSensorDto {
  @ApiPropertyOptional({
    description: `°C, ${TEMPERATURE_MIN_C} és ${TEMPERATURE_MAX_C} között, 0,1 fokra kerekítve`,
    example: 21.5,
  })
  @IsOptional()
  @IsNumber({}, { message: 'a hőmérséklet szám (°C)' })
  @Min(TEMPERATURE_MIN_C)
  @Max(TEMPERATURE_MAX_C)
  tC?: number;

  @ApiPropertyOptional({
    enum: ['read', 'out_of_range'],
    nullable: true,
    description: 'Szenzorhiba szimulációja; null: nincs hiba',
  })
  @IsOptional()
  @IsIn(['read', 'out_of_range'])
  error?: TemperatureError | null;
}

/** Egy energiamérő-csatorna (fázis) állítható mezői; csak a megadottak változnak. */
export class SetChannelDto {
  @ApiPropertyOptional({
    description: 'W, előjeles: + vételezés, − visszatáplálás',
    example: 850,
  })
  @IsOptional()
  @IsNumber({}, { message: 'a teljesítmény szám (W)' })
  @Min(-CHANNEL_POWER_MAX)
  @Max(CHANNEL_POWER_MAX)
  power?: number;

  @ApiPropertyOptional({ description: 'V', example: 230 })
  @IsOptional()
  @IsNumber({}, { message: 'a feszültség szám (V)' })
  @Min(0)
  @Max(300)
  voltage?: number;

  @ApiPropertyOptional({ example: 0.95 })
  @IsOptional()
  @IsNumber({}, { message: 'a teljesítménytényező szám' })
  @Min(0)
  @Max(1)
  powerFactor?: number;

  @ApiPropertyOptional({ description: 'Hz', example: 50 })
  @IsOptional()
  @IsNumber({}, { message: 'a frekvencia szám (Hz)' })
  @Min(45)
  @Max(65)
  frequency?: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'A; null: a teljesítményből számolt',
  })
  @IsOptional()
  @IsNumber({}, { message: 'az áramerősség szám (A)' })
  @Min(0)
  @Max(100)
  currentOverride?: number | null;

  @ApiPropertyOptional({ description: 'Wh, a vételezett energia új értéke' })
  @IsOptional()
  @IsNumber({}, { message: 'a számláló értéke szám (Wh)' })
  @Min(0)
  @Max(1e12)
  energyImportWh?: number;

  @ApiPropertyOptional({ description: 'Wh, a visszatáplált energia új értéke' })
  @IsOptional()
  @IsNumber({}, { message: 'a számláló értéke szám (Wh)' })
  @Min(0)
  @Max(1e12)
  energyExportWh?: number;
}

/** Az inverter (Fronius GEN24) állítható mezői; csak a megadottak változnak. */
export class SetInverterDto {
  @ApiPropertyOptional({ description: 'W, napelemes termelés', example: 2150 })
  @IsOptional()
  @IsNumber({}, { message: 'a napelem teljesítménye szám (W)' })
  @Min(0)
  @Max(INVERTER_PV_MAX)
  pvPower?: number;

  @ApiPropertyOptional({
    description: 'W, akkumulátor: + kisütés, − töltés',
    example: -250,
  })
  @IsOptional()
  @IsNumber({}, { message: 'az akkumulátor teljesítménye szám (W)' })
  @Min(-INVERTER_BATTERY_MAX)
  @Max(INVERTER_BATTERY_MAX)
  batteryPower?: number;

  @ApiPropertyOptional({ description: '%, töltöttség', example: 76.5 })
  @IsOptional()
  @IsNumber({}, { message: 'a töltöttség szám (%)' })
  @Min(0)
  @Max(100)
  soc?: number;

  @ApiPropertyOptional({
    type: [Number],
    description: 'V, az L1, L2, L3 fázisfeszültség',
    example: [235.7, 241.5, 235.8],
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsNumber({}, { each: true, message: 'a feszültség szám (V)' })
  @Min(0, { each: true })
  @Max(300, { each: true })
  voltages?: [number, number, number];

  @ApiPropertyOptional({
    description: 'Wh, a leadott energia (E_Total) új értéke',
  })
  @IsOptional()
  @IsNumber({}, { message: 'a számláló értéke szám (Wh)' })
  @Min(0)
  @Max(1e12)
  energyTotalWh?: number;
}
