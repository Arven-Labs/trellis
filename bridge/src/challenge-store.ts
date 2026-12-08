import type { Challenge, Clock } from "./types.js";

export interface ChallengeStoreOptions extends Clock {
  ttlMs: number;
  maxEntries: number;
}

export interface TakenChallenge {
  uid: string;
  challenge: Challenge;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export class ChallengeStore {
  constructor(_options: ChallengeStoreOptions) {}

  // Um desafio ativo por uid: emitir de novo apaga o anterior. Devolve false
  // se o teto de entradas foi atingido (e nada foi guardado).
  issue(_uid: string, _challenge: Challenge): boolean {
    return false;
  }

  // Síncrono de propósito: lê e apaga na mesma volta do laço de eventos.
  take(_nonce: string): TakenChallenge | undefined {
    return undefined;
  }
}
