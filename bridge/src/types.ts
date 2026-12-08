// Tipos da fronteira com o TruthID. Espelham, de forma estrutural, o que
// `truthid/sdk/typescript/src/types.ts` define (AuthChallenge, AuthResponse,
// VerifyAuthResult). A ponte não importa o SDK nesta fatia (ADR 0006).

export interface Challenge {
  type: "challenge";
  nonce: string;
  issuedAt: number; // ms desde a época
  origin: string;
}

// O que o celular envia. Só estes campos entram; qualquer outro é descartado.
export interface PhoneResponse {
  approved: true;
  nonce: string;
  signature: string; // hex "0x..."
  deviceAddress: string; // "0x" + 40 hex
  sessionSignature?: string;
}

export interface VerifyResult {
  valid: boolean;
  identityId?: bigint;
  deviceAddress?: string;
  reason?: string;
}

// Fronteira de I/O (RPC on-chain). Pode lançar: quem chama trata como negação.
export interface Verifier {
  verify(params: {
    challenge: Challenge;
    response: PhoneResponse;
    ttlMs: number;
  }): Promise<VerifyResult>;
}

export interface Clock {
  now(): number;
}
