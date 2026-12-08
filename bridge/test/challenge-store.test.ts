import { describe, expect, it } from "vitest";
import { ChallengeStore } from "../src/challenge-store.js";
import { FakeClock, NONCE_A, NONCE_B, TTL, challenge } from "./helpers.js";

function newStore(maxEntries = 3) {
  const clock = new FakeClock();
  const store = new ChallengeStore({ now: () => clock.now(), ttlMs: TTL, maxEntries });
  return { clock, store };
}

describe("ChallengeStore: índice por uid e limpeza (teto)", () => {
  it("um uid que teve o desafio tomado e volta com o teto cheio não passa do teto", () => {
    const { clock, store } = newStore(1);
    const c = "66666666-6666-4666-8666-666666666666";
    expect(store.issue("uid-A", challenge(NONCE_A, clock.now()))).toBe(true);
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
    expect(store.issue("uid-B", challenge(NONCE_B, clock.now()))).toBe(true);
    expect(store.issue("uid-A", challenge(c, clock.now()))).toBe(false);
    expect(store.take(c)).toBeUndefined();
  });

  it("um uid cujo desafio expirou e foi limpo volta com o teto cheio sem passar do teto", () => {
    const { clock, store } = newStore(1);
    const c = "66666666-6666-4666-8666-666666666666";
    expect(store.issue("uid-A", challenge(NONCE_A, clock.now()))).toBe(true);
    clock.advance(TTL + 1);
    expect(store.issue("uid-B", challenge(NONCE_B, clock.now()))).toBe(true);
    expect(store.issue("uid-A", challenge(c, clock.now()))).toBe(false);
    expect(store.take(c)).toBeUndefined();
  });

  it("no instante exato do TTL o desafio ainda ocupa a vaga (a limpeza não o apaga)", () => {
    const { clock, store } = newStore(1);
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    clock.advance(TTL);
    expect(store.issue("uid-B", challenge(NONCE_B, clock.now()))).toBe(false);
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
  });
});

describe("ChallengeStore: configuração numérica (fail-closed)", () => {
  const invalidos = [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];

  it("recusa na construção ttlMs ou maxEntries que não seja inteiro seguro positivo", () => {
    const clock = new FakeClock();
    expect(() => new ChallengeStore({ now: () => clock.now(), ttlMs: TTL, maxEntries: 1 })).not.toThrow();
    const aceitos: string[] = [];
    for (const v of invalidos) {
      for (const campo of ["ttlMs", "maxEntries"] as const) {
        const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 3, [campo]: v };
        try {
          new ChallengeStore(opts);
          aceitos.push(`${campo}=${String(v)}`);
        } catch {
          // esperado
        }
      }
    }
    expect(aceitos).toEqual([]);
  });

  it("recusa acima do teto superior (3.600.000 ms e 100.000 entradas) e aceita no limite", () => {
    const clock = new FakeClock();
    const novo = (ttlMs: number, maxEntries: number) =>
      new ChallengeStore({ now: () => clock.now(), ttlMs, maxEntries });
    expect(() => novo(3_600_000, 100_000)).not.toThrow();
    expect(() => novo(3_600_001, 3)).toThrow();
    expect(() => novo(30_000, 100_001)).toThrow();
  });

  it("a validação vale para sempre: mudar as opções depois de construir não desliga o TTL", () => {
    const clock = new FakeClock();
    const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 3 };
    const store = new ChallengeStore(opts);
    opts.ttlMs = Number.NaN;
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    clock.advance(TTL + 1);
    expect(store.take(NONCE_A)).toBeUndefined();
  });

  it("a validação vale para sempre: mudar as opções depois de construir não desliga o teto", () => {
    const clock = new FakeClock();
    const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 1 };
    const store = new ChallengeStore(opts);
    opts.maxEntries = Number.NaN;
    expect(store.issue("uid-A", challenge(NONCE_A, clock.now()))).toBe(true);
    expect(store.issue("uid-B", challenge(NONCE_B, clock.now()))).toBe(false);
  });
});

describe("ChallengeStore", () => {
  it("devolve o desafio emitido, com o uid da interação", () => {
    const { clock, store } = newStore();
    const c = challenge(NONCE_A, clock.now());
    expect(store.issue("uid-A", c)).toBe(true);
    expect(store.take(NONCE_A)).toEqual({ uid: "uid-A", challenge: c });
  });

  it("entrega o nonce uma só vez", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
    expect(store.take(NONCE_A)).toBeUndefined();
  });

  it("nonce desconhecido não devolve nada e não gasta o nonce válido", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    expect(store.take(NONCE_B)).toBeUndefined();
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
  });

  it("renovar o QR da interação apaga o nonce anterior", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    expect(store.issue("uid-A", challenge(NONCE_B, clock.now()))).toBe(true);
    expect(store.take(NONCE_B)?.uid).toBe("uid-A");
    expect(store.take(NONCE_A)).toBeUndefined();
  });

  it("renovar o QR de uma interação não mexe nas outras", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-B", challenge(NONCE_B, clock.now()));
    store.issue("uid-A", challenge("33333333-3333-4333-8333-333333333333", clock.now()));
    expect(store.take(NONCE_B)?.uid).toBe("uid-B");
  });

  it("um nonce já ativo em outra interação não é roubado", () => {
    const { clock, store } = newStore();
    expect(store.issue("uid-A", challenge(NONCE_A, clock.now()))).toBe(true);
    expect(store.issue("uid-B", challenge(NONCE_A, clock.now()))).toBe(false);
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
  });

  it("vale até o TTL exato e expira um milissegundo depois", () => {
    const a = newStore();
    a.store.issue("uid-A", challenge(NONCE_A, a.clock.now()));
    a.clock.advance(TTL);
    expect(a.store.take(NONCE_A)?.uid).toBe("uid-A");

    const b = newStore();
    b.store.issue("uid-A", challenge(NONCE_A, b.clock.now()));
    b.clock.advance(TTL + 1);
    expect(b.store.take(NONCE_A)).toBeUndefined();
  });

  it("recusa emitir além do teto e não guarda o recusado", () => {
    const { clock, store } = newStore(3);
    const nonces = ["a1", "a2", "a3"].map((n) => `${n}${NONCE_A.slice(2)}`);
    nonces.forEach((n, i) => expect(store.issue(`uid-${i}`, challenge(n, clock.now()))).toBe(true));
    expect(store.issue("uid-extra", challenge(NONCE_B, clock.now()))).toBe(false);
    expect(store.take(NONCE_B)).toBeUndefined();
    expect(store.take(nonces[0] ?? "")?.uid).toBe("uid-0");
  });

  it("renovar uma interação existente com o teto cheio não conta duas vezes", () => {
    const { clock, store } = newStore(2);
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-B", challenge(NONCE_B, clock.now()));
    const novo = "44444444-4444-4444-8444-444444444444";
    expect(store.issue("uid-A", challenge(novo, clock.now()))).toBe(true);
    expect(store.take(novo)?.uid).toBe("uid-A");
  });

  it("entradas expiradas liberam espaço para emitir de novo", () => {
    const { clock, store } = newStore(2);
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-B", challenge(NONCE_B, clock.now()));
    expect(store.issue("uid-C", challenge("55555555-5555-4555-8555-555555555555", clock.now()))).toBe(
      false,
    );
    clock.advance(TTL + 1);
    expect(store.issue("uid-C", challenge("55555555-5555-4555-8555-555555555555", clock.now()))).toBe(
      true,
    );
  });
});
