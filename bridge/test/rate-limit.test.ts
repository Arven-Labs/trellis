import { describe, expect, it } from "vitest";
import { MAX_ENTRIES, MAX_TTL_MS } from "../src/limits.js";
import { RateLimiter } from "../src/rate-limit.js";
import { FakeClock } from "./helpers.js";

function limiter(max = 3, windowMs = 60_000) {
  const clock = new FakeClock();
  return { clock, rl: new RateLimiter({ now: () => clock.now(), max, windowMs }) };
}

function usar(rl: RateLimiter, vezes: number): boolean[] {
  return Array.from({ length: vezes }, () => rl.allow());
}

describe("RateLimiter (janela fixa, global)", () => {
  it("permite `max` chamadas na janela e nega a seguinte", () => {
    const { rl } = limiter(3);
    expect(usar(rl, 5)).toEqual([true, true, true, false, false]);
  });

  it("a janela começa na 1ª chamada e libera exatamente em windowMs (>=)", () => {
    const { clock, rl } = limiter(2, 60_000);
    expect(usar(rl, 3)).toEqual([true, true, false]);
    clock.advance(59_999);
    expect(rl.allow()).toBe(false); // ainda dentro da janela
    clock.advance(1);
    expect(rl.allow()).toBe(true); // 60.000 ms depois da 1ª chamada
  });

  it("o contador volta a zero na janela nova", () => {
    const { clock, rl } = limiter(2, 1_000);
    expect(usar(rl, 3)).toEqual([true, true, false]);
    clock.advance(1_000);
    expect(usar(rl, 3)).toEqual([true, true, false]);
  });

  it("a janela é fixa: chamadas negadas não a empurram", () => {
    const { clock, rl } = limiter(1, 1_000);
    expect(rl.allow()).toBe(true);
    clock.advance(500);
    expect(rl.allow()).toBe(false);
    clock.advance(499);
    expect(rl.allow()).toBe(false);
    clock.advance(1); // 1.000 ms depois da 1ª, e 500 depois da última negada
    expect(rl.allow()).toBe(true);
  });

  it("recusa na construção max e windowMs que desligariam o limite, e aceita o teto exato", () => {
    const clock = new FakeClock();
    const invalidos = [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, "5"];
    const aceitos: string[] = [];
    for (const v of invalidos) {
      for (const campo of ["max", "windowMs"] as const) {
        const opts = { now: () => clock.now(), max: 3, windowMs: 1_000, [campo]: v };
        try {
          new RateLimiter(opts as never);
          aceitos.push(`${campo}=${String(v)}`);
        } catch {
          // esperado
        }
      }
    }
    expect(aceitos).toEqual([]);
    expect(() => new RateLimiter({ now: () => 0, max: MAX_ENTRIES, windowMs: MAX_TTL_MS })).not.toThrow();
    expect(() => new RateLimiter({ now: () => 0, max: MAX_ENTRIES + 1, windowMs: 1_000 })).toThrow();
    expect(() => new RateLimiter({ now: () => 0, max: 3, windowMs: MAX_TTL_MS + 1 })).toThrow();
  });

  it("copia as opções: mudá-las depois da construção não altera o limite", () => {
    const clock = new FakeClock();
    const opts = { now: () => clock.now(), max: 2, windowMs: 1_000 };
    const rl = new RateLimiter(opts);
    opts.max = Number.NaN;
    opts.windowMs = Number.NaN;
    expect(usar(rl, 3)).toEqual([true, true, false]);
    clock.advance(1_000); // a janela original (1.000 ms) ainda vale
    expect(rl.allow()).toBe(true);
  });
});
