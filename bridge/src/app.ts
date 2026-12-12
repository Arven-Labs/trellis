import type { Env } from "./config.js";
import type { Bridge } from "./server.js";
import type { Verifier } from "./types.js";

// ESQUELETO da fatia 3a (falha por asserção).

export const RELAY_ACK_VAR = "TRELLIS_POC_RELAY_ACCEPTED";
export const RELAY_ACK_VALUE = "accept-qr-relay-poc-only";

export interface App {
  bridge: Bridge;
  host: string;
  port: number;
}

// Monta a ponte a partir do ambiente. Recusa subir sem a trava do relay (C1, ADR 0006).
// `deps.verifier` existe para teste; em produção vale o `truthid-sdk`.
export function createApp(_env: Env, _deps: { verifier?: Verifier } = {}): App {
  return { bridge: undefined as unknown as Bridge, host: "", port: 0 };
}
