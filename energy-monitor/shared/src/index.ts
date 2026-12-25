/**
 * Az energiamonitor backendje és frontendje közös típusai.
 *
 * Előjelek (minden érték wattban):
 * - hálózat (főmérő): pozitív = vételezés a hálózatból, negatív = betáplálás a hálózatba;
 * - áramforrás (inverter): pozitív = termelés (AC kimenet), negatív = az inverter fogyaszt
 *   (pl. hálózatról tölti az akkumulátort);
 * - fogyasztó: pozitív = fogyasztás.
 */

export const PHASE_IDS = ['L1', 'L2', 'L3'] as const;
export type PhaseId = (typeof PHASE_IDS)[number];

/** Fázisonkénti teljesítmény (W) L1, L2, L3 sorrendben; a nem mért fázison 0. */
export type PhaseValues = [number, number, number];

export type PhaseCount = 1 | 3;

/** A WebSocket végpont útvonala. */
export const ENERGY_WS_PATH = '/ws';

export type MeterType =
  | 'shelly-gen1'
  | 'shelly-gen2'
  | 'shelly-3em-gen3'
  | 'fronius-meter'
  | 'fronius-gen24'
  | 'tasmota';

export type NodeKind = 'grid' | 'source' | 'consumer' | 'rest';

export interface EnergyNode {
  id: string;
  name: string;
  kind: NodeKind;
  /** A mérő típusa; a számolt „nem mért fogyasztás” csomópontnál null. */
  meterType: MeterType | null;
  /** Hány fázisú a mérő. */
  phases: PhaseCount;
  /** Egyfázisú mérőnél a fázis, amelyre a mért kör csatlakozik. */
  phase: PhaseId | null;
  /** Egyedi ikon: egy ICON_PRESETS név vagy egy Bootstrap Icons név (bi-…); null = alapértelmezett. */
  icon: string | null;
  /** Fázisonkénti teljesítmény (W), a fenti előjelekkel. */
  power: PhaseValues;
  /** A fázisok összege (W). */
  total: number;
  /** Van-e friss mért érték (a staleAfterMs-en belül). */
  online: boolean;
  /** Az utolsó mért érték ideje (ISO), vagy null, ha még nem jött adat. */
  updatedAt: string | null;
  /** Inverternél: napelem- és akkumulátoradatok, ha az inverter jelenti őket. */
  inverter?: InverterExtra;
}

export interface InverterExtra {
  /** A napelemek DC teljesítménye (W), éjjel 0. */
  pv: number | null;
  /** Akkumulátor teljesítménye (W): pozitív = kisütés, negatív = töltés. */
  battery: number | null;
  /** Akkumulátor töltöttsége (%). */
  soc: number | null;
}

export interface EnergySnapshot {
  /** A pillanatkép ideje (ISO). */
  ts: string;
  mqttConnected: boolean;
  /** A központi (hálózati) mérő; szigetüzemben null. */
  grid: EnergyNode | null;
  sources: EnergyNode[];
  consumers: EnergyNode[];
  /** A ház fogyasztásának a mért fogyasztókkal nem lefedett része (számolt). */
  rest: EnergyNode;
  /** A ház teljes fogyasztása: hálózat + források (számolt). */
  house: { power: PhaseValues; total: number };
}

/** A WebSocketen a szerverről érkező üzenetek. */
export type EnergyWsMessage = { type: 'snapshot'; data: EnergySnapshot };

export function zeroPhases(): PhaseValues {
  return [0, 0, 0];
}

export function sumPhases(values: PhaseValues): number {
  return values[0] + values[1] + values[2];
}

export function phaseIndex(phase: PhaseId): 0 | 1 | 2 {
  return PHASE_IDS.indexOf(phase) as 0 | 1 | 2;
}

// --- Energiaösszesítés ------------------------------------------------------

/** Az összesítés időszaka: az aktuális óra, nap, hét (hétfőtől), hónap vagy év. */
export const ENERGY_PERIODS = ['hour', 'day', 'week', 'month', 'year'] as const;
export type EnergyPeriod = (typeof ENERGY_PERIODS)[number];

/**
 * Egy csomópont energiája (Wh) az időszakban.
 * pos/neg: fázisonként a pozitív és a negatív irányú energia (a teljesítmény
 * előjele szerint; pl. főmérőnél vételezés/betáplálás, akkunál kisütés/töltés).
 * posSum/negSum: ugyanez a fázisok pillanatnyi összegéből (energiamérleg).
 */
export interface EnergyTotals {
  pos: PhaseValues;
  neg: PhaseValues;
  posSum: number;
  negSum: number;
}

export interface EnergySummary {
  period: EnergyPeriod;
  /** Az időszak kezdete (ISO). */
  from: string;
  /** Az összesítés vége, azaz most (ISO). */
  to: string;
  timeZone: string;
  /** Csomópont-azonosító → energia. Lásd energyNodeIds. */
  nodes: Record<string, EnergyTotals>;
}

/** A ház teljes fogyasztásának csomópont-azonosítója az összesítésben (foglalt). */
export const HOUSE_NODE_ID = 'house';

/** Az inverterhez tartozó napelem és akkumulátor csomópont-azonosítója. */
export const pvNodeId = (sourceId: string): string => `${sourceId}-pv`;
export const batteryNodeId = (sourceId: string): string =>
  `${sourceId}-battery`;

export function emptyTotals(): EnergyTotals {
  return { pos: [0, 0, 0], neg: [0, 0, 0], posSum: 0, negSum: 0 };
}

// --- Ikonok ------------------------------------------------------------------

/**
 * A konfigurációban megadható beépített ikonnevek. Ezek mellett bármely
 * Bootstrap Icons név is megadható "bi-" előtaggal (https://icons.getbootstrap.com/).
 */
export const ICON_PRESETS = [
  'klima',
  'hoszivattyu',
  'mosogep',
  'mosogatogep',
  'szaritogep',
  'hutogep',
  'lampa',
  'autotolto',
  'bojler',
  'fozolap',
  'suto',
  'tv',
  'szamitogep',
  'router',
  'ventilator',
  'medence',
  'dugalj',
] as const;
export type IconPreset = (typeof ICON_PRESETS)[number];

/** Érvényes ikonnév-e (beépített vagy bi-…). */
export function isValidIcon(name: string): boolean {
  return (
    (ICON_PRESETS as readonly string[]).includes(name) ||
    /^bi-[a-z0-9-]+$/.test(name)
  );
}

// --- Belépés -----------------------------------------------------------------

/** GET /api/auth/status válasza. */
export interface AuthStatus {
  /** Be van-e kapcsolva a jelszóvédelem. */
  enabled: boolean;
  /** A kérés érvényes munkamenet-sütivel jött-e (kikapcsolt védelemnél mindig igaz). */
  authenticated: boolean;
}

/** A WebSocket bezárási kódja, ha a kapcsolat belépés nélkül jött. */
export const WS_CLOSE_UNAUTHORIZED = 4401;
