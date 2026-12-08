import type { Allowlist } from "./allowlist.js";
import type { ApprovalBoard } from "./approval-board.js";
import type { ChallengeStore } from "./challenge-store.js";
import type { Verifier } from "./types.js";

export interface PhonePostDeps {
  store: ChallengeStore;
  verifier: Verifier;
  allowlist: Allowlist;
  board: ApprovalBoard;
  ttlMs: number;
}

// Resposta uniforme: não distingue os motivos de recusa.
export interface PhonePostResult {
  ok: boolean;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export async function handlePhonePost(
  _body: unknown,
  _deps: PhonePostDeps,
): Promise<PhonePostResult> {
  return { ok: false };
}
