/**
 * Sikertelen belépések korlátozása IP-címenként: windowMs alatt legfeljebb
 * maxFailures hibás próbálkozás, utána a lejáratig minden kérés elutasítva.
 */
export class LoginLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 10,
    private readonly windowMs = 15 * 60_000,
  ) {}

  /** Hány ms múlva próbálkozhat újra (0 = most is). */
  retryAfter(ip: string, now = Date.now()): number {
    const recent = this.recent(ip, now);
    if (recent.length < this.maxFailures) return 0;
    return recent[0] + this.windowMs - now;
  }

  fail(ip: string, now = Date.now()): void {
    const recent = this.recent(ip, now);
    recent.push(now);
    this.failures.set(ip, recent);
  }

  succeed(ip: string): void {
    this.failures.delete(ip);
  }

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    if (list.length === 0) this.failures.delete(ip);
    return list;
  }
}
