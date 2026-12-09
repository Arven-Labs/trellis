import { afterEach, describe, expect, it, vi } from "vitest";
import { monotonicClock } from "../src/clock.js";

const dorme = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
afterEach(() => vi.restoreAllMocks());

describe("monotonicClock", () => {
  it("avança com o tempo real: depois de ~40 ms, a diferença fica entre 30 ms e 2 s", async () => {
    const clock = monotonicClock();
    const a = clock.now();
    await dorme(40);
    const diferenca = clock.now() - a;
    expect(diferenca).toBeGreaterThanOrEqual(30);
    expect(diferenca).toBeLessThan(2_000);
  });

  it("não segue o relógio de parede: com Date.now saltando para trás, continua sem recuar", async () => {
    const clock = monotonicClock();
    const a = clock.now();
    vi.spyOn(Date, "now").mockReturnValue(1_000); // salto de NTP para o passado
    await dorme(25);
    const b = clock.now();
    expect(b - a).toBeGreaterThanOrEqual(20);
  });

  it("não depende de Date.now nem para avançar: com Date.now congelado, avança", async () => {
    vi.spyOn(Date, "now").mockReturnValue(5_000_000_000_000);
    const clock = monotonicClock();
    const a = clock.now();
    await dorme(25);
    expect(clock.now() - a).toBeGreaterThanOrEqual(20);
  });

  it("devolve um número finito e nunca decrescente em chamadas seguidas", () => {
    const clock = monotonicClock();
    const vistos = Array.from({ length: 1_000 }, () => clock.now());
    expect(vistos.every(Number.isFinite)).toBe(true);
    const recuos = vistos.filter((v, i) => i > 0 && v < (vistos[i - 1] ?? 0));
    expect(recuos).toEqual([]);
  });
});
