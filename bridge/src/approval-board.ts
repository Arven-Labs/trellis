import { MAX_ENTRIES, MAX_TTL_MS, assertPositiveSafeInteger } from "./limits.js";
import type { Clock } from "./types.js";

export interface ApprovalBoardOptions extends Clock {
  ttlMs: number;
  maxEntries: number;
}

interface Approval {
  identityId: bigint;
  expiresAt: number;
}

export class ApprovalBoard {
  private readonly approvals = new Map<string, Approval>();

  // Valores copiados na construção: a validação vale para sempre, mesmo que o
  // objeto de opções seja alterado depois.
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options: ApprovalBoardOptions) {
    assertPositiveSafeInteger("ApprovalBoard.ttlMs", options.ttlMs, MAX_TTL_MS);
    assertPositiveSafeInteger("ApprovalBoard.maxEntries", options.maxEntries, MAX_ENTRIES);
    this.now = () => options.now();
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries;
  }

  // Marca "uid aprovado com identityId". A 1ª aprovação da interação vale: uma
  // 2ª não troca a identidade. Devolve false se já existe ou se o teto foi atingido.
  approve(uid: string, identityId: bigint): boolean {
    this.purgeExpired();
    if (this.approvals.has(uid)) return false;
    if (this.approvals.size >= this.maxEntries) return false;
    this.approvals.set(uid, { identityId, expiresAt: this.now() + this.ttlMs });
    return true;
  }

  // Uso único: devolve a identidade e apaga. Expirada ou ausente: undefined.
  consume(uid: string): bigint | undefined {
    const approval = this.approvals.get(uid);
    if (approval === undefined) return undefined;
    this.approvals.delete(uid);
    if (this.now() > approval.expiresAt) return undefined;
    return approval.identityId;
  }

  // Há aprovação vigente do uid? Não a consome (o `consume` é só do `finish`).
  has(uid: string): boolean {
    const approval = this.approvals.get(uid);
    return approval !== undefined && this.now() <= approval.expiresAt;
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [uid, approval] of this.approvals) {
      if (now > approval.expiresAt) this.approvals.delete(uid);
    }
  }
}
