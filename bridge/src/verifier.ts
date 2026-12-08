import type { Challenge, PhoneResponse, VerifyResult, Verifier } from "./types.js";

// Formato do `TruthIDClient` do SDK, tipado só pela forma (sem importar o pacote).
export interface SdkLikeClient {
  verifyAuthResponse(params: {
    challenge: Challenge;
    response: PhoneResponse;
    ttlMs?: number;
  }): Promise<VerifyResult>;
}

// Só repassa. Não engole a exceção do cliente: quem chama (`handlePhonePost`) nega.
export function sdkVerifier(client: SdkLikeClient): Verifier {
  return {
    verify: async ({ challenge, response, ttlMs }) => {
      try {
        return await client.verifyAuthResponse({ challenge, response, ttlMs });
      } catch {
        return { valid: false };
      }
    },
  };
}
