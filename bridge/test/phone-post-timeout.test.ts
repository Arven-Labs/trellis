import { describe, expect, it } from "vitest";
import { handlePhonePost } from "../src/phone-post.js";
import { MAX_PHONE_TIMEOUT_MS } from "../src/limits.js";
import { NONCE_A, validBody, world, type VerifyImpl } from "./helpers.js";

const dorme = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const PENDENTE = Symbol("pendente");

// Com o esqueleto (sem prazo) um verificador mudo pendura a chamada: a corrida
// com um sentinela faz o teste falhar por asserção, não por timeout do runner.
async function comSentinela<T>(p: Promise<T>, ms = 1_000): Promise<T | typeof PENDENTE> {
  const sentinela = dorme(ms).then((): typeof PENDENTE => PENDENTE);
  return Promise.race([p, sentinela]);
}

const aprovaApos =
  (ms: number): VerifyImpl =>
  async () => {
    await dorme(ms);
    return { valid: true, identityId: 7n };
  };
const mudo: VerifyImpl = () => new Promise(() => {});

describe("handlePhonePost: prazo do verificador", () => {
  it("controle: verificador que responde dentro do prazo aprova", async () => {
    const w = world({ verify: aprovaApos(5), verifyTimeoutMs: 500 });
    expect(await comSentinela(handlePhonePost(validBody(NONCE_A), w.deps))).toEqual({ ok: true });
    expect(w.board.consume("uid-A")).toBe(7n);
  });

  it("verificador que não responde: nega dentro do prazo, e o nonce fica gasto", async () => {
    const w = world({ verify: mudo, verifyTimeoutMs: 30 });
    expect(await comSentinela(handlePhonePost(validBody(NONCE_A), w.deps))).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
    expect(w.store.take(NONCE_A)).toBeUndefined();
    expect(w.calls).toHaveLength(1);
  });

  it("resposta que chega depois do prazo não aprova nada, nem depois de esperar", async () => {
    const w = world({ verify: aprovaApos(80), verifyTimeoutMs: 20 });
    expect(await comSentinela(handlePhonePost(validBody(NONCE_A), w.deps))).toEqual({ ok: false });
    await dorme(150);
    expect(w.board.consume("uid-A")).toBeUndefined();
  });

  it("verifyTimeoutMs inválido nega sem chamar o verificador, e o teto exato vale", async () => {
    const aceitos: string[] = [];
    for (const v of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, MAX_PHONE_TIMEOUT_MS + 1]) {
      const w = world({ verifyTimeoutMs: v });
      const r = await comSentinela(handlePhonePost(validBody(NONCE_A), w.deps));
      if (r !== PENDENTE && r.ok) aceitos.push(String(v));
      if (w.calls.length > 0) aceitos.push(`chamou com ${String(v)}`);
    }
    expect(aceitos).toEqual([]);
    const w = world({ verifyTimeoutMs: MAX_PHONE_TIMEOUT_MS });
    expect(await comSentinela(handlePhonePost(validBody(NONCE_A), w.deps))).toEqual({ ok: true });
  });
});
