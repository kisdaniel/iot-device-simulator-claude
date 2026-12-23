import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import type { EnergySnapshot, EnergySummary } from '@energy-monitor/shared';
import { type Box, buildLayout, flowDuration, type ViewMode, type Wire } from './schematic-layout';

/** Sematikus vezetékezési ábra animált energiafolyammal. */
@Component({
  selector: 'app-schematic',
  templateUrl: './schematic.html',
  styleUrl: './schematic.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Schematic {
  readonly snapshot = input.required<EnergySnapshot>();
  readonly mode = input<ViewMode>(1);
  /** Ha meg van adva, az időszak energiáját mutatja (animáció nélkül). */
  readonly energy = input<EnergySummary | null>(null);

  /** A rendelkezésre álló szélesség; ennél szélesebb fogyasztósor több sorba törik. */
  private readonly width = signal(Number.POSITIVE_INFINITY);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => {
        const width = Math.floor(entry.contentRect.width);
        // Kis változásra (pl. görgetősáv) ne rendezze át az ábrát.
        if (width > 0 && Math.abs(width - this.width()) >= 20) this.width.set(width);
      });
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected readonly layout = computed(() =>
    buildLayout(this.snapshot(), this.mode(), this.energy(), this.width()),
  );

  protected flowStyle(wire: Wire): Record<string, string> | null {
    if (this.energy()) return null;
    const duration = flowDuration(wire.power);
    if (duration === null) return null;
    return {
      'animation-duration': `${duration}s`,
      'animation-direction': wire.power >= 0 ? 'normal' : 'reverse',
    };
  }

  protected iconGlyph(box: Box): string {
    return this.glyph(box.icon);
  }

  protected glyph(icon: string): string {
    return ICONS[icon] ?? '';
  }

  protected trackWire(_: number, wire: Wire): string {
    return wire.id;
  }
}

/** Bootstrap Icons kódpontok (a betűkészlet az SVG szövegben is használható). */
const ICONS: Record<string, string> = {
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
