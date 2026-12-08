import { inspect } from "node:util";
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
const MIN_SECRET_LENGTH = 32;
const MIN_DISTINCT_CHARS = 8;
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

interface UrlOptions {
  allowQuery?: boolean; // o rpcUrl pode levar a chave do provedor na query
  originOnly?: boolean; // esquema + host (+ porta), sem caminho nem barra final
}

// O parser WHATWG tira espaços e controles e aceita `\`, então o texto cru também
// é conferido: o valor devolvido é o mesmo que foi validado.
const DIRTY_RAW = /[\s\\\u0000-\u001f\u007f]/;

// https sempre; http só para localhost e 127.0.0.1 (CI e desenvolvimento).
function url(name: string, value: string, options: UrlOptions = {}): string {
  if (DIRTY_RAW.test(value)) throw new Error(`${name}: tem espaço, controle ou barra invertida`);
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
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(`${name}: não pode ter usuário nem senha`);
  }
  // `new URL("https://a/#").hash` é "", então o `#` e o `?` vazios são vistos no texto cru.
  if (value.includes("#")) throw new Error(`${name}: não pode ter fragmento`);
  if (options.allowQuery !== true && value.includes("?")) {
    throw new Error(`${name}: não pode ter query`);
  }
  if (options.originOnly === true && parsed.origin !== value) {
    throw new Error(`${name}: precisa ser só esquema e host (sem caminho)`);
  }
  return value;
}

// Comprimento sozinho não é força: 32 vezes "x" passa no comprimento. Exige 8
// símbolos distintos, o que um hex ou base64url de 32 bytes cumpre com folga.
function strong(name: string, value: string): string {
  if (value.length < MIN_SECRET_LENGTH || new Set(value).size < MIN_DISTINCT_CHARS) {
    throw new Error(
      `${name}: precisa ter ao menos ${MIN_SECRET_LENGTH} caracteres e ${MIN_DISTINCT_CHARS} símbolos distintos`,
    );
  }
  return value;
}

function parseBoolean(env: Env, name: string): boolean {
  const raw = required(env, name);
  if (raw !== "true" && raw !== "false") throw new Error(`${name}: precisa ser true ou false`);
  return raw === "true";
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
  return raw.split(",").map((key) => strong("TRELLIS_COOKIE_KEYS", key));
}

// O objeto guarda segredo, JWKS privado e chaves de cookie em campos comuns: um
// `console.log(config)` ou um log de erro os vazaria. `toJSON` e `inspect` (não
// enumeráveis, o código continua lendo os campos) devolvem um texto fixo.
const REDACTED = "[BridgeConfig: campos redigidos]";
function redacted(config: BridgeConfig): BridgeConfig {
  Object.defineProperty(config, "toJSON", { value: () => REDACTED, enumerable: false });
  Object.defineProperty(config, inspect.custom, { value: () => REDACTED, enumerable: false });
  return config;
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
  // O RPC é parte da base confiável (ADR 0006): em mainnet não vale o padrão do SDK.
  if (network === "base-mainnet" && rpcRaw === undefined) {
    throw new Error("TRELLIS_RPC_URL: obrigatório em base-mainnet");
  }
  const config: BridgeConfig = {
    issuer: url("TRELLIS_ISSUER", required(env, "TRELLIS_ISSUER")),
    origin: url("TRELLIS_ORIGIN", required(env, "TRELLIS_ORIGIN"), { originOnly: true }),
    network: network as Network,
    clientId: required(env, "TRELLIS_CLIENT_ID"),
    clientSecret: strong("TRELLIS_CLIENT_SECRET", required(env, "TRELLIS_CLIENT_SECRET")),
    redirectUri: url("TRELLIS_REDIRECT_URI", required(env, "TRELLIS_REDIRECT_URI")),
    jwks: parseJwks(required(env, "TRELLIS_JWKS")),
    cookieKeys: parseCookieKeys(required(env, "TRELLIS_COOKIE_KEYS")),
    allowlist: Allowlist.parse(allowlistRaw === "" ? [] : allowlistRaw.split(",")),
    emailDomain,
    challengeTtlMs: integer(env, "TRELLIS_CHALLENGE_TTL_MS", MAX_TTL_MS),
    sessionTtlSeconds: integer(env, "TRELLIS_SESSION_TTL_S", MAX_SESSION_TTL_S),
    interactionTtlSeconds: integer(env, "TRELLIS_INTERACTION_TTL_S", MAX_SESSION_TTL_S),
    behindProxy: parseBoolean(env, "TRELLIS_BEHIND_PROXY"),
  };
  if (rpcRaw !== undefined) config.rpcUrl = url("TRELLIS_RPC_URL", rpcRaw, { allowQuery: true });
  return redacted(config);
}
