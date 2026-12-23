/**
 * Az ábra ikonjai. A legtöbb a Bootstrap Icons betűkészlet egy karaktere
 * (https://icons.getbootstrap.com/, MIT licenc); azokhoz az eszközökhöz, amelyek
 * nincsenek benne (mosógép, mosogatógép, hűtő…), saját vonalas SVG rajz van,
 * 16×16-os rácson, a Bootstrap Icons stílusában.
 */

export type ResolvedIcon = { kind: 'glyph'; char: string } | { kind: 'svg'; paths: string[] };

/** Lekerekített téglalap SVG path-ként. */
function rect(x: number, y: number, w: number, h: number, r = 0): string {
  return (
    `M${x + r} ${y}H${x + w - r}` +
    (r ? `A${r} ${r} 0 0 1 ${x + w} ${y + r}` : '') +
    `V${y + h - r}` +
    (r ? `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` : '') +
    `H${x + r}` +
    (r ? `A${r} ${r} 0 0 1 ${x} ${y + h - r}` : '') +
    `V${y + r}` +
    (r ? `A${r} ${r} 0 0 1 ${x + r} ${y}` : '') +
    'Z'
  );
}

/** Kör SVG path-ként. */
function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
}

/** Saját rajzok (vonalak, kitöltés nélkül). */
const SVG_ICONS: Record<string, string[]> = {
  // Klíma beltéri egység: ház, zsalu, kiáramló levegő.
  klima: [
    rect(1, 2.5, 14, 7, 1.5),
    'M3.5 7.5H12.5',
    'M4 11.5q1 1.5 0 3',
    'M8 11.5q1 1.5 0 3',
    'M12 11.5q1 1.5 0 3',
  ],
  // Hőszivattyú kültéri egység: ház, ventilátor.
  hoszivattyu: [
    rect(1, 2, 14, 12, 1.5),
    circle(7, 8, 3.8),
    circle(7, 8, 0.8),
    'M7 4.2V7.2M7 8.8V11.8M3.2 8H6.2M7.8 8H10.8',
    'M12.5 5V11',
  ],
  // Mosógép: kezelősáv, kerek ajtó.
  mosogep: [
    rect(1.5, 1, 13, 14, 2),
    'M1.5 4.5H14.5',
    circle(8, 10, 3.3),
    'M3.5 2.75H5M10 2.75H12.5',
  ],
  // Szárítógép: mint a mosógép, az ajtóban hullámos levegővel.
  szaritogep: [
    rect(1.5, 1, 13, 14, 2),
    'M1.5 4.5H14.5',
    circle(8, 10, 3.3),
    'M6 9.2q1 -0.8 2 0t2 0M6 11q1 -0.8 2 0t2 0',
    'M3.5 2.75H5',
  ],
  // Mosogatógép: kezelősáv, fogantyú, kosarak.
  mosogatogep: [
    rect(1.5, 1, 13, 14, 2),
    'M1.5 4.5H14.5',
    'M5.5 6.5H10.5',
    'M4 9.5H12M4 12H12',
    'M4 9.5V12M8 9.5V12M12 9.5V12',
    'M11 2.75H12.5',
  ],
  // Hűtő: két ajtó fogantyúval.
  hutogep: [rect(3, 0.75, 10, 14.5, 1.5), 'M3 5.75H13', 'M5 2.25V4.25', 'M5 7.5V10.5'],
  // Sütő: kezelősáv gombokkal, ablakos ajtó.
  suto: [
    rect(1.5, 1.5, 13, 13, 1.5),
    'M1.5 4.5H14.5',
    rect(4, 6.5, 8, 5.5, 0.8),
    'M4 3H5M7.5 3H8.5M11 3H12',
  ],
};

/** A beépített nevek és az alapértelmezett ikonok Bootstrap Icons kódpontjai. */
const GLYPHS: Record<string, string> = {
  // Beépített nevek
  lampa: '\uF46B', // bi-lightbulb
  autotolto: '\uF83A', // bi-ev-station
  bojler: '\uF5CE', // bi-thermometer-high
  fozolap: '\uF7F6', // bi-fire
  tv: '\uF5ED', // bi-tv
  szamitogep: '\uF6A6', // bi-pc-display
  router: '\uF6EC', // bi-router
  ventilator: '\uF670', // bi-fan
  medence: '\uF617', // bi-water
  dugalj: '\uF4F7', // bi-plug
  // Az ábra saját ikonjai
  'bi-lightning-charge-fill': '\uF46C',
  'bi-speedometer2': '\uF580',
  'bi-sun-fill': '\uF5A1',
  'bi-cpu': '\uF2D6',
  'bi-battery-half': '\uF187',
  'bi-plug': '\uF4F7',
  'bi-plug-fill': '\uF4F6',
  'bi-question-circle': '\uF505',
  'bi-arrow-right': '\uF138',
  'bi-arrow-left': '\uF12F',
};

const resolvedCache = new Map<string, string>();

/**
 * Tetszőleges bi-… név karaktere a betöltött Bootstrap Icons stíluslapból
 * (a ::before tartalmából); ismeretlen névnél üres.
 */
function glyphFromStylesheet(name: string): string {
  const cached = resolvedCache.get(name);
  if (cached !== undefined) return cached;
  let char = '';
  if (typeof document !== 'undefined') {
    const probe = document.createElement('i');
    probe.className = `bi ${name}`;
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const content = getComputedStyle(probe, '::before').content;
    probe.remove();
    if (content && content !== 'none' && content !== 'normal')
      char = content.replace(/^["']|["']$/g, '');
  }
  resolvedCache.set(name, char);
  return char;
}

/** Az ikon név szerint: saját rajz, beépített karakter vagy tetszőleges bi-… ikon. */
export function resolveIcon(name: string): ResolvedIcon {
  const paths = SVG_ICONS[name];
  if (paths) return { kind: 'svg', paths };
  const glyph = GLYPHS[name] ?? (name.startsWith('bi-') ? glyphFromStylesheet(name) : '');
  return { kind: 'glyph', char: glyph };
}

/** A saját rajzú ikonok nevei (a tesztekhez és a dokumentációhoz). */
export const SVG_ICON_NAMES = Object.keys(SVG_ICONS);
