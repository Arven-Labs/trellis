import { MAX_ENTRIES, MAX_TTL_MS, assertPositiveSafeInteger } from "./limits.js";
import type { Challenge, Clock } from "./types.js";

export interface ChallengeStoreOptions extends Clock {
  ttlMs: number;
  maxEntries: number;
}

export interface TakenChallenge {
  uid: string;
  challenge: Challenge;
}

interface Entry {
  uid: string;
  challenge: Challenge;
  expiresAt: number;
}

export class ChallengeStore {
  private readonly byNonce = new Map<string, Entry>();
  private readonly nonceByUid = new Map<string, string>();

  // Valores copiados na construção: a validação vale para sempre, mesmo que o
  // objeto de opções seja alterado depois.
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options: ChallengeStoreOptions) {
    assertPositiveSafeInteger("ChallengeStore.ttlMs", options.ttlMs, MAX_TTL_MS);
    assertPositiveSafeInteger("ChallengeStore.maxEntries", options.maxEntries, MAX_ENTRIES);
    this.now = () => options.now();
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries;
  }

  // Um desafio ativo por uid: emitir de novo apaga o anterior. Devolve false
  // se o teto de entradas foi atingido ou se o nonce já é de outra interação
  // (e nada foi guardado nem apagado).
  issue(uid: string, challenge: Challenge): boolean {
    this.purgeExpired();
    const owner = this.byNonce.get(challenge.nonce);
    if (owner !== undefined && owner.uid !== uid) return false;

    const previousNonce = this.nonceByUid.get(uid);
    const occupied = this.byNonce.size - (previousNonce === undefined ? 0 : 1);
    if (occupied >= this.maxEntries) return false;

    if (previousNonce !== undefined) this.byNonce.delete(previousNonce);
    this.byNonce.set(challenge.nonce, {
      uid,
      challenge,
      expiresAt: this.now() + this.ttlMs,
    });
    this.nonceByUid.set(uid, challenge.nonce);
    return true;
  }

  // Atômico de propósito: lê e apaga na mesma volta do laço de eventos (sem
  // `await` no meio). Dois POSTs do mesmo nonce, mesmo simultâneos, não passam os dois.
  take(nonce: string): TakenChallenge | undefined {
    const entry = this.byNonce.get(nonce);
    if (entry === undefined) return undefined;
    this.byNonce.delete(nonce);
    this.nonceByUid.delete(entry.uid);
    if (this.now() > entry.expiresAt) return undefined;
    return { uid: entry.uid, challenge: entry.challenge };
  }

  // O desafio ativo do uid, sem gastá-lo (a tela de login o relê a cada recarga).
  // Expirado: undefined; não apaga nada (a limpeza é do `issue`).
  peek(uid: string): Challenge | undefined {
    const nonce = this.nonceByUid.get(uid);
    if (nonce === undefined) return undefined;
    const entry = this.byNonce.get(nonce);
    if (entry === undefined || this.now() >= entry.expiresAt) return undefined;
    // Cópia: quem recebe (a tela de login) não altera o desafio que o `take` entrega.
    return { ...entry.challenge };
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [nonce, entry] of this.byNonce) {
      if (now > entry.expiresAt) {
        this.byNonce.delete(nonce);
        this.nonceByUid.delete(entry.uid);
      }
    }
  }
}
