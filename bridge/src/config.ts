import { Allowlist } from "./allowlist.js";
import { MAX_TTL_MS, assertPositiveSafeInteger } from "./limits.js";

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
  behindProxy: boolean;
}

export type Env = Record<string, string | undefined>;

const NETWORKS: readonly Network[] = ["base-sepolia", "base-mainnet"];
const MAX_SESSION_TTL_S = 3_600;
const MIN_COOKIE_KEY_LENGTH = 32;
const DECIMAL = /^[1-9][0-9]*$/;
const INVALID_DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+invalid$/i;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

// As mensagens de erro citam só o NOME da variável, nunca o valor: o segredo do
// cliente, as chaves de cookie e o JWKS não podem ir parar em log.
function required(env: Env, name: string): string {
  const value = env[name];
  if (typeof value !== "string" || value === "") throw new Error(`${name}: obrigatório`);
  return value;
}

// https sempre; http só para localhost e 127.0.0.1 (CI e desenvolvimento).
function url(name: string, value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name}: não é uma URL`);
  }
  const ok =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname));
  if (!ok) throw new Error(`${name}: precisa ser https (http só em localhost e 127.0.0.1)`);
  return value;
}

function integer(env: Env, name: string, max: number): number {
  const raw = required(env, name);
  if (!DECIMAL.test(raw)) throw new Error(`${name}: precisa ser um inteiro positivo`);
  const value = Number(raw);
  assertPositiveSafeInteger(name, value, max);
  return value;
}

function parseJwks(raw: string): BridgeConfig["jwks"] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Não repassa a mensagem do JSON.parse: ela pode citar um trecho da chave.
    throw new Error("TRELLIS_JWKS: não é JSON");
  }
  const keys = (parsed as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error("TRELLIS_JWKS: precisa ter ao menos uma chave em `keys`");
  }
  for (const key of keys) {
    // Sem a parte privada (`d`) a ponte não consegue assinar o id_token.
    if (typeof key !== "object" || key === null || typeof (key as { d?: unknown }).d !== "string") {
      throw new Error("TRELLIS_JWKS: toda chave precisa ser privada (campo `d`)");
    }
  }
  return { keys: keys as Array<Record<string, unknown>> };
}

function parseCookieKeys(raw: string): string[] {
  const keys = raw.split(",");
  if (keys.some((key) => key.length < MIN_COOKIE_KEY_LENGTH)) {
    throw new Error(`TRELLIS_COOKIE_KEYS: cada chave precisa ter ao menos ${MIN_COOKIE_KEY_LENGTH} caracteres`);
  }
  return keys;
}

// Lê e valida tudo antes de devolver; qualquer defeito lança e a ponte não sobe.
// Nenhuma variável tem valor padrão (a rede, a lista e as chaves menos ainda).
export function loadConfig(env: Env): BridgeConfig {
  const network = required(env, "TRELLIS_NETWORK");
  if (!(NETWORKS as readonly string[]).includes(network)) {
    throw new Error("TRELLIS_NETWORK: precisa ser base-sepolia ou base-mainnet");
  }
  const emailDomain = required(env, "TRELLIS_EMAIL_DOMAIN");
  if (!INVALID_DOMAIN.test(emailDomain)) {
    throw new Error("TRELLIS_EMAIL_DOMAIN: precisa terminar em .invalid (RFC 2606)");
  }
  const allowlistRaw = env["TRELLIS_ALLOWLIST"];
  if (typeof allowlistRaw !== "string") throw new Error("TRELLIS_ALLOWLIST: obrigatório");

  const rpcRaw = env["TRELLIS_RPC_URL"];
  const config: BridgeConfig = {
    issuer: url("TRELLIS_ISSUER", required(env, "TRELLIS_ISSUER")),
    origin: url("TRELLIS_ORIGIN", required(env, "TRELLIS_ORIGIN")),
    network: network as Network,
    clientId: required(env, "TRELLIS_CLIENT_ID"),
    clientSecret: required(env, "TRELLIS_CLIENT_SECRET"),
    redirectUri: url("TRELLIS_REDIRECT_URI", required(env, "TRELLIS_REDIRECT_URI")),
    jwks: parseJwks(required(env, "TRELLIS_JWKS")),
    cookieKeys: parseCookieKeys(required(env, "TRELLIS_COOKIE_KEYS")),
    allowlist: Allowlist.parse(allowlistRaw === "" ? [] : allowlistRaw.split(",")),
    emailDomain,
    challengeTtlMs: integer(env, "TRELLIS_CHALLENGE_TTL_MS", MAX_TTL_MS),
    sessionTtlSeconds: integer(env, "TRELLIS_SESSION_TTL_S", MAX_SESSION_TTL_S),
    interactionTtlSeconds: integer(env, "TRELLIS_INTERACTION_TTL_S", MAX_SESSION_TTL_S),
    behindProxy: false, // provisório (esqueleto do delta da auditoria)
  };
  if (rpcRaw !== undefined) config.rpcUrl = url("TRELLIS_RPC_URL", rpcRaw);
  return config;
}
