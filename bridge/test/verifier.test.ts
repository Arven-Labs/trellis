import { describe, expect, it } from "vitest";
import { sdkVerifier, type SdkLikeClient } from "../src/verifier.js";
import type { PhoneResponse, VerifyResult } from "../src/types.js";
import { DEVICE, NONCE_A, SIG, challenge } from "./helpers.js";

const response: PhoneResponse = {
  approved: true,
  nonce: NONCE_A,
  signature: SIG,
  deviceAddress: DEVICE,
  sessionSignature: SIG,
};

describe("sdkVerifier", () => {
  it("repassa desafio, resposta e ttl ao cliente e devolve o resultado", async () => {
    const recebido: unknown[] = [];
    const resultado: VerifyResult = { valid: true, identityId: 7n, deviceAddress: DEVICE };
    const client: SdkLikeClient = {
      verifyAuthResponse: async (params) => {
        recebido.push(params);
        return resultado;
      },
    };
    const c = challenge(NONCE_A, 1_000_000);
    const r = await sdkVerifier(client).verify({ challenge: c, response, ttlMs: 15_000 });
    expect(r).toEqual(resultado);
    expect(recebido).toEqual([{ challenge: c, response, ttlMs: 15_000 }]);
  });

  it("não engole a exceção do cliente (quem chama é que nega)", async () => {
    const ok: SdkLikeClient = {
      verifyAuthResponse: async () => ({ valid: true, identityId: 7n }),
    };
    const c = challenge(NONCE_A, 1_000_000);
    await expect(sdkVerifier(ok).verify({ challenge: c, response, ttlMs: 1 })).resolves.toMatchObject({
      valid: true,
    });
    const quebrado: SdkLikeClient = {
      verifyAuthResponse: async () => {
        throw new Error("rpc fora");
      },
    };
    await expect(sdkVerifier(quebrado).verify({ challenge: c, response, ttlMs: 1 })).rejects.toThrow(
      "rpc fora",
    );
  });
});
