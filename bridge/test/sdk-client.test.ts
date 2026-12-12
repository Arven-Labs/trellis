import { afterEach, describe, expect, it, vi } from "vitest";
import { createChallengeIssuer } from "../src/sdk-client.js";
import { validConfig } from "./config-helpers.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Usa o `truthid-sdk` de verdade: `createChallenge` não faz rede.
describe("emissor de desafio", () => {
  afterEach(() => vi.useRealTimers());

  it("emite um desafio no formato do celular, com a origem da configuração", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const config = validConfig();
    const emitido = createChallengeIssuer(config)("uid-1");
    expect(emitido).toEqual({
      type: "challenge",
      nonce: expect.stringMatching(UUID) as string,
      issuedAt: 1_700_000_000_000,
      origin: config.origin,
    });
  });

  it("a origem do desafio é a da configuração, não a do issuer", () => {
    const config = validConfig({ TRELLIS_ISSUER: "https://ponte.example.invalid/x" });
    expect(config.issuer).not.toBe(config.origin);
    expect(createChallengeIssuer(config)("u").origin).toBe("https://ponte.example.invalid");
  });

  it("cada chamada traz um nonce novo", () => {
    const emitir = createChallengeIssuer(validConfig());
    const nonces = new Set([emitir("a").nonce, emitir("b").nonce, emitir("a").nonce]);
    expect(nonces.size).toBe(3);
  });
});
