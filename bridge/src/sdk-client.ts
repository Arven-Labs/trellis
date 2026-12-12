import type { BridgeConfig } from "./config.js";
import type { Challenge, Verifier } from "./types.js";

// ESQUELETO da fatia 3a (falha por asserção; a implementação vem depois da rodada vermelha).

// Verificador real: o `TruthIDClient` do `truthid-sdk` com a rede e o RPC da configuração.
export function createSdkVerifier(_config: BridgeConfig): Verifier {
  return { verify: async () => ({ valid: false }) };
}

// Emissor de desafio do SDK: `createChallenge(config.origin)`.
export function createChallengeIssuer(_config: BridgeConfig): (uid: string) => Challenge {
  return () => ({ type: "challenge", nonce: "", issuedAt: 0, origin: "" });
}
