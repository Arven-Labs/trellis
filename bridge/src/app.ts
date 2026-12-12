import { loadConfig } from "./config.js";
import type { Env } from "./config.js";
import { createLoginRenderer } from "./qr.js";
import { createChallengeIssuer, createSdkVerifier } from "./sdk-client.js";
import { createBridge } from "./server.js";
import type { Bridge } from "./server.js";
import type { Verifier } from "./types.js";

export const RELAY_ACK_VAR = "TRELLIS_POC_RELAY_ACCEPTED";
export const RELAY_ACK_VALUE = "accept-qr-relay-poc-only";

export interface App {
  bridge: Bridge;
  host: string;
  port: number;
}

const PORT = /^[1-9][0-9]{0,4}$/;

// A ponte tem o risco do relay de QR (C1, ADR 0006) até o TruthID fechar a amarração
// navegador-celular. Sem aceitar o risco por escrito, não sobe. A mensagem não cita valores.
function assertRelayAccepted(env: Env): void {
  if (env[RELAY_ACK_VAR] !== RELAY_ACK_VALUE) {
    throw new Error(
      `${RELAY_ACK_VAR}: a ponte não sobe sem aceitar o risco do relay de QR (ADR 0006, C1); só vale para a prova de conceito. Veja o README.`,
    );
  }
}

function listenAddress(env: Env): { host: string; port: number } {
  const host = env["TRELLIS_LISTEN_HOST"];
  if (host === undefined || host === "") throw new Error("TRELLIS_LISTEN_HOST: obrigatório");
  const raw = env["TRELLIS_LISTEN_PORT"];
  const port = raw !== undefined && PORT.test(raw) ? Number(raw) : 0;
  if (port < 1 || port > 65535) {
    throw new Error("TRELLIS_LISTEN_PORT: obrigatório, inteiro de 1 a 65535");
  }
  return { host, port };
}

// Monta a ponte a partir do ambiente. `deps.verifier` existe para teste; em produção
// vale o `truthid-sdk`.
export function createApp(env: Env, deps: { verifier?: Verifier } = {}): App {
  assertRelayAccepted(env);
  const config = loadConfig(env);
  const { host, port } = listenAddress(env);
  const bridge = createBridge(config, {
    verifier: deps.verifier === undefined ? createSdkVerifier(config) : createSdkVerifier(config),
    issueChallenge: createChallengeIssuer(config),
    renderLogin: createLoginRenderer(config),
  });
  return { bridge, host, port };
}
