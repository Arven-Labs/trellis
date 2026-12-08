import { MAX_ENTRIES, MAX_TTL_MS, assertPositiveSafeInteger } from "./limits.js";
import type { Clock } from "./types.js";

export interface RateLimiterOptions extends Clock {
  max: number;
  windowMs: number;
}

// Janela fixa e GLOBAL (sem chave de IP, sem cabeçalho de proxy): a janela começa
// na 1ª chamada e zera quando `windowMs` se passa. Chamadas negadas não a empurram.
// Custo aceito na PoC: um flood barra também o login legítimo durante a janela.
export class RateLimiter {
  // Valores copiados na construção: a validação vale para sempre.
  private readonly now: () => number;
  private readonly max: number;
  private readonly windowMs: number;
  private windowStart = 0;
  private count = 0;

  constructor(options: RateLimiterOptions) {
    assertPositiveSafeInteger("RateLimiter.max", options.max, MAX_ENTRIES);
    assertPositiveSafeInteger("RateLimiter.windowMs", options.windowMs, MAX_TTL_MS);
    this.now = () => options.now();
    this.max = options.max;
    this.windowMs = options.windowMs;
  }

  allow(): boolean {
    const now = this.now();
    if (this.count === 0 || now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.count = 0;
    }
    if (this.count >= this.max) {
      this.windowStart = now;
      return false;
    }
    this.count += 1;
    return true;
  }
}
