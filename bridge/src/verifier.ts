import type { Challenge, PhoneResponse, VerifyResult, Verifier } from "./types.js";

// Formato do `TruthIDClient` do SDK, tipado só pela forma (sem importar o pacote).
export interface SdkLikeClient {
  verifyAuthResponse(params: {
    challenge: Challenge;
    response: PhoneResponse;
    ttlMs?: number;
  }): Promise<VerifyResult>;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export function sdkVerifier(_client: SdkLikeClient): Verifier {
  return {
    verify: async () => ({ valid: false }),
  };
}
