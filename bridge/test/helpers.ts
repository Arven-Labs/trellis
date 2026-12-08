import { Allowlist } from "../src/allowlist.js";
import { ApprovalBoard } from "../src/approval-board.js";
import { ChallengeStore } from "../src/challenge-store.js";
import type { PhonePostDeps } from "../src/phone-post.js";
import type { Challenge, VerifyResult, Verifier } from "../src/types.js";

export class FakeClock {
  constructor(public t = 1_000_000) {}
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}

export const TTL = 30_000;
export const NONCE_A = "11111111-1111-4111-8111-111111111111";
export const NONCE_B = "22222222-2222-4222-8222-222222222222";
export const DEVICE = `0x${"ab".repeat(20)}`;
export const SIG = `0x${"cd".repeat(65)}`;

export function challenge(nonce: string, issuedAt: number): Challenge {
  return { type: "challenge", nonce, issuedAt, origin: "https://ponte.example.invalid" };
}

export function validBody(nonce: string): Record<string, unknown> {
  return { approved: true, nonce, signature: SIG, deviceAddress: DEVICE, sessionSignature: SIG };
}

export interface VerifierCall {
  challenge: Challenge;
  response: Record<string, unknown>;
  ttlMs: number;
}

export type VerifyImpl = (call: VerifierCall) => Promise<VerifyResult>;

export const approves =
  (identityId: bigint): VerifyImpl =>
  async () => ({ valid: true, identityId, deviceAddress: DEVICE });

export interface WorldOptions {
  allow?: string[];
  verify?: VerifyImpl;
  storeMax?: number;
  boardMax?: number;
  ttlMs?: number;
  verifyTimeoutMs?: number;
}

// Um mundo novo por cenário: relógio falso, uma interação "uid-A" com o desafio NONCE_A
// já emitido, lista de permitidos ["7"] e um verificador que aprova a identidade 7.
export function world(options: WorldOptions = {}) {
  const clock = new FakeClock();
  const store = new ChallengeStore({
    now: () => clock.now(),
    ttlMs: TTL,
    maxEntries: options.storeMax ?? 10,
  });
  const board = new ApprovalBoard({
    now: () => clock.now(),
    ttlMs: TTL,
    maxEntries: options.boardMax ?? 10,
  });
  const allowlist = Allowlist.parse(options.allow ?? ["7"]);
  const calls: VerifierCall[] = [];
  const impl = options.verify ?? approves(7n);
  const verifier: Verifier = {
    verify: async (params) => {
      const call: VerifierCall = {
        challenge: params.challenge,
        response: { ...params.response },
        ttlMs: params.ttlMs,
      };
      calls.push(call);
      return impl(call);
    },
  };
  const deps: PhonePostDeps = {
    store,
    verifier,
    allowlist,
    board,
    ttlMs: options.ttlMs ?? TTL,
    verifyTimeoutMs: options.verifyTimeoutMs ?? 5_000,
  };
  const issued = store.issue("uid-A", challenge(NONCE_A, clock.now()));
  return { clock, store, board, allowlist, calls, deps, issued };
}
