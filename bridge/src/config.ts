import { Allowlist } from "./allowlist.js";

export type Network = "base-sepolia" | "base-mainnet";

export interface BridgeConfig {
  issuer: string;
  origin: string;
  network: Network;
  rpcUrl?: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  jwks: { keys: Array<Record<string, unknown>> };
  cookieKeys: string[];
  allowlist: Allowlist;
  emailDomain: string;
  challengeTtlMs: number;
  sessionTtlSeconds: number;
  interactionTtlSeconds: number;
}

export type Env = Record<string, string | undefined>;

// ESQUELETO (etapa 1 da fatia 2a): não valida nada, para os testes de recusa
// falharem por asserção em vez de passarem por "lançou not implemented".
export function loadConfig(env: Env): BridgeConfig {
  return {
    issuer: env["TRELLIS_ISSUER"] ?? "",
    origin: env["TRELLIS_ORIGIN"] ?? "",
    network: (env["TRELLIS_NETWORK"] ?? "") as Network,
    clientId: env["TRELLIS_CLIENT_ID"] ?? "",
    clientSecret: env["TRELLIS_CLIENT_SECRET"] ?? "",
    redirectUri: env["TRELLIS_REDIRECT_URI"] ?? "",
    jwks: { keys: [] },
    cookieKeys: [],
    allowlist: Allowlist.parse([]),
    emailDomain: env["TRELLIS_EMAIL_DOMAIN"] ?? "",
    challengeTtlMs: 0,
    sessionTtlSeconds: 0,
    interactionTtlSeconds: 0,
  };
}
