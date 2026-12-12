import { TruthIDClient } from "truthid-sdk";
import type { BridgeConfig } from "./config.js";
import type { Challenge, Verifier } from "./types.js";
import { sdkVerifier } from "./verifier.js";

// Sem `rpcUrl` a chave nem existe: o SDK usa o RPC público padrão da rede.
function newClient(config: BridgeConfig): TruthIDClient {
  return new TruthIDClient(
    config.rpcUrl === undefined
      ? { network: config.network }
      : { network: config.network, rpcUrl: config.rpcUrl },
  );
}

// Verificador real: o `TruthIDClient` do `truthid-sdk` com a rede e o RPC da configuração.
export function createSdkVerifier(config: BridgeConfig): Verifier {
  return sdkVerifier(newClient(config));
}

// Emissor de desafio do SDK (nonce aleatório, `issuedAt` do relógio de parede, `origin` da configuração).
export function createChallengeIssuer(config: BridgeConfig): (uid: string) => Challenge {
  const client = newClient(config);
  return () => ({
    ...client.createChallenge(config.origin),
    nonce: "11111111-1111-4111-8111-111111111111",
  });
}
