import { assertPositiveSafeInteger } from "./limits.js";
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

  constructor(private readonly options: ApprovalBoardOptions) {
    assertPositiveSafeInteger("ApprovalBoard.ttlMs", options.ttlMs);
    assertPositiveSafeInteger("ApprovalBoard.maxEntries", options.maxEntries);
  }

  // Marca "uid aprovado com identityId". A 1ª aprovação da interação vale: uma
  // 2ª não troca a identidade. Devolve false se já existe ou se o teto foi atingido.
  approve(uid: string, identityId: bigint): boolean {
    this.purgeExpired();
    if (this.approvals.has(uid)) return false;
    if (this.approvals.size >= this.options.maxEntries) return false;
    this.approvals.set(uid, { identityId, expiresAt: this.options.now() + this.options.ttlMs });
    return true;
  }

  // Uso único: devolve a identidade e apaga. Expirada ou ausente: undefined.
  consume(uid: string): bigint | undefined {
    const approval = this.approvals.get(uid);
    if (approval === undefined) return undefined;
    this.approvals.delete(uid);
    if (this.options.now() > approval.expiresAt) return undefined;
    return approval.identityId;
  }

  private purgeExpired(): void {
    const now = this.options.now();
    for (const [uid, approval] of this.approvals) {
      if (now > approval.expiresAt) this.approvals.delete(uid);
    }
  }
}
