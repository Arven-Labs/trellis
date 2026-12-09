import type { Allowlist } from "./allowlist.js";
import type { ApprovalBoard } from "./approval-board.js";
import type { ChallengeStore } from "./challenge-store.js";
import { MAX_PHONE_TIMEOUT_MS, MAX_TTL_MS, isPositiveSafeInteger } from "./limits.js";
import type { PhoneResponse, VerifyResult, Verifier } from "./types.js";

export interface PhonePostDeps {
  store: ChallengeStore;
  verifier: Verifier;
  allowlist: Allowlist;
  board: ApprovalBoard;
  ttlMs: number;
  // Prazo do `verifier.verify` (RPC). Estourou: nega; o nonce já foi gasto.
  verifyTimeoutMs: number;
}

// Resposta uniforme: não distingue os motivos de recusa.
export interface PhonePostResult {
  ok: boolean;
}

const DENY: PhonePostResult = { ok: false };
// Tetos, não tamanhos exatos. A assinatura do celular tem 65 bytes (130 hex): o
// teste de vetor do truthid (`device_key_signature_vector_test.dart:51`) afirma
// `length == 65`; o fonte do web3dart não foi lido. O nonce do SDK é um UUID (36).
// O teto evita repassar uma string enorme ao verificador (RPC); ela já está em
// memória aqui, então o limite real de corpo é da camada HTTP (fatia 2).
const SIGNATURE = /^0x[0-9a-fA-F]{1,130}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const MAX_NONCE_LENGTH = 64;

// O corpo vem de rede aberta e o SDK lê `approved` por veracidade ("false" passa):
// a validação de esquema é feita aqui, antes de gastar o nonce e de chamar o SDK.
function parseBody(body: unknown): PhoneResponse | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const raw = body as Record<string, unknown>;
  const { approved, nonce, signature, deviceAddress, sessionSignature } = raw;
  if (approved !== true) return undefined;
  if (typeof nonce !== "string" || nonce === "" || nonce.length > MAX_NONCE_LENGTH) return undefined;
  if (typeof signature !== "string" || !SIGNATURE.test(signature)) return undefined;
  if (typeof deviceAddress !== "string" || !ADDRESS.test(deviceAddress)) return undefined;
  const response: PhoneResponse = { approved, nonce, signature, deviceAddress };
  if (sessionSignature !== undefined) {
    if (typeof sessionSignature !== "string" || !SIGNATURE.test(sessionSignature)) return undefined;
    response.sessionSignature = sessionSignature;
  }
  return response;
}

// Corrida contra o prazo. O timer é sempre limpo; uma rejeição tardia do verificador
// é engolida aqui (a chamada já foi negada, e não deve virar rejeição sem dono).
async function verifyWithTimeout(
  deps: PhonePostDeps,
  params: Parameters<Verifier["verify"]>[0],
): Promise<VerifyResult | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    // `verify` pode lançar de forma síncrona: a chamada fica DENTRO do `try`,
    // para o `finally` limpar o timer em todo caminho.
    const verifying = deps.verifier.verify(params);
    verifying.catch(() => {});
    const expired = new Promise<undefined>((ok) => {
      timer = setTimeout(() => ok(undefined), deps.verifyTimeoutMs);
    });
    return await Promise.race([verifying, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function handlePhonePost(
  body: unknown,
  deps: PhonePostDeps,
): Promise<PhonePostResult> {
  try {
    // Sem TTL válido o SDK não aplicaria a janela de 30 s (`> NaN` é sempre false).
    if (!isPositiveSafeInteger(deps.ttlMs, MAX_TTL_MS)) return DENY;
    if (!isPositiveSafeInteger(deps.verifyTimeoutMs, MAX_PHONE_TIMEOUT_MS)) return DENY;
    const response = parseBody(body);
    if (response === undefined) return DENY;

    // `take` é atômico (lê e apaga na mesma volta do laço de eventos): dois
    // POSTs simultâneos do mesmo nonce não passam os dois pelo verificador.
    const taken = deps.store.take(response.nonce);
    if (taken === undefined) return DENY;

    const result = await verifyWithTimeout(deps, {
      challenge: taken.challenge,
      response,
      ttlMs: deps.ttlMs,
    });
    if (result === undefined) return DENY;
    if (result.valid !== true || typeof result.identityId !== "bigint") return DENY;
    if (!deps.allowlist.has(result.identityId)) return DENY;
    return deps.board.approve(taken.uid, result.identityId) ? { ok: true } : DENY;
  } catch {
    return DENY;
  }
}
