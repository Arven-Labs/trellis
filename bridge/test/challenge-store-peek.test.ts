import { describe, expect, it } from "vitest";
import { ChallengeStore } from "../src/challenge-store.js";
import { FakeClock, NONCE_A, NONCE_B, TTL, challenge } from "./helpers.js";

function newStore(maxEntries = 3) {
  const clock = new FakeClock();
  const store = new ChallengeStore({ now: () => clock.now(), ttlMs: TTL, maxEntries });
  return { clock, store };
}

describe("ChallengeStore.peek: o desafio ativo do uid, sem gastá-lo", () => {
  it("devolve o desafio emitido para o uid e o deixa no lugar (o take depois ainda o acha)", () => {
    const { clock, store } = newStore();
    const emitido = challenge(NONCE_A, clock.now());
    expect(store.issue("uid-A", emitido)).toBe(true);
    expect(store.peek("uid-A")).toEqual(emitido);
    expect(store.peek("uid-A")).toEqual(emitido); // 2ª vez: não gastou
    expect(store.take(NONCE_A)?.uid).toBe("uid-A");
  });

  it("uid desconhecido, ou de outra interação, não recebe o desafio alheio", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-B", challenge(NONCE_B, clock.now()));
    expect(store.peek("uid-A")?.nonce).toBe(NONCE_A);
    expect(store.peek("uid-B")?.nonce).toBe(NONCE_B);
    expect(store.peek("uid-C")).toBeUndefined();
  });

  it("depois de reemitir, devolve o desafio NOVO (o anterior foi apagado)", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-A", challenge(NONCE_B, clock.now()));
    expect(store.peek("uid-A")?.nonce).toBe(NONCE_B);
  });

  it("depois de tomado, não devolve mais", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.take(NONCE_A);
    expect(store.peek("uid-A")).toBeUndefined();
  });

  it("no instante exato do TTL ainda devolve; 1 ms depois, não (e a vaga é liberada)", () => {
    const { clock, store } = newStore(1);
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    clock.advance(TTL);
    expect(store.peek("uid-A")?.nonce).toBe(NONCE_A);
    clock.advance(1);
    expect(store.peek("uid-A")).toBeUndefined();
    // A leitura de um expirado não prende a vaga: outro uid emite com o teto de 1.
    expect(store.issue("uid-B", challenge(NONCE_B, clock.now()))).toBe(true);
  });

  it("o `take` do nonce de OUTRO uid não afeta o peek deste", () => {
    const { clock, store } = newStore();
    store.issue("uid-A", challenge(NONCE_A, clock.now()));
    store.issue("uid-B", challenge(NONCE_B, clock.now()));
    store.take(NONCE_B);
    expect(store.peek("uid-A")?.nonce).toBe(NONCE_A);
  });
});
