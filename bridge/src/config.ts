import { inspect } from "node:util";
import { Allowlist } from "./allowlist.js";
import {
  MAX_BODY_BYTES_LIMIT,
  MAX_ENTRIES,
  MAX_HTTP_REQUEST_TIMEOUT_MS,
  MAX_PHONE_TIMEOUT_MS,
  MAX_TTL_MS,
  assertPositiveSafeInteger,
} from "./limits.js";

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
  phoneRateMax: number;
  phoneRateWindowMs: number;
  phoneBodyMaxBytes: number;
  verifyTimeoutMs: number;
  readTimeoutMs: number;
  httpHeadersTimeoutMs: number;
  httpRequestTimeoutMs: number;
  httpMaxConnections: number;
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

// Uma grafia só para esquema, host e porta (o `iss` e a redirect_uri casam byte a
// byte com o que o Forgejo envia, e o valor devolvido é o texto cru): esquema e
// host em minúsculas ASCII, rótulos DNS de até 63 caracteres sem hífen na ponta,
// porta explícita só quando não é a padrão. Caminho e query em ASCII imprimível
// sem `"`, `#` nem `\`; o percent-encoding NÃO é normalizado (`%7c` e `%7C` são
// duas grafias aceitas). Sem userinfo (`@` não está no host), sem fragmento.
// O parser WHATWG reescreve ou descarta muita coisa (`https:host`, `https://@host`,
// U+200B, `127.1`), então ele é só a conferência final, não a validação. O que
// ele reescreve no caminho e na query varia com a versão do Node (`^` no Node 26
// sim, no 22 não). O CI roda o 22 e o `engines` pede `>=22`: em outra versão a
// ponte pode recusar ou aceitar caminhos que o CI não viu.
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const MAX_HOST_LENGTH = 253;
const CANONICAL_URL = new RegExp(
  "^(https?)://" +
    `(${LABEL}(?:\\.${LABEL})*)` +
    "(?::([1-9][0-9]{0,4}))?" +
    "((?:/[\\x21\\x24-\\x3e\\x40-\\x5b\\x5d-\\x7e]*)?)" +
    "((?:\\?[\\x21\\x24-\\x5b\\x5d-\\x7e]+)?)$",
);
const URL_FORM =
  "forma esperada: <esquema>://<host em minúsculas>[:<porta não padrão>][/caminho], em ASCII";
const BAD_PERCENT = /%(?![0-9A-Fa-f]{2})/;

// https sempre; http só para localhost e 127.0.0.1 (CI e desenvolvimento).
function url(name: string, value: string, options: UrlOptions = {}): string {
  const match = CANONICAL_URL.exec(value);
  if (match === null || BAD_PERCENT.test(value)) throw new Error(`${name}: ${URL_FORM}`);
  const [, scheme, host, port, path = "", query = ""] = match;
  if ((host ?? "").length > MAX_HOST_LENGTH) throw new Error(`${name}: ${URL_FORM}`);
  if (scheme === "http" && !LOCAL_HOSTS.has(host ?? "")) {
    throw new Error(`${name}: precisa ser https (http só em localhost e 127.0.0.1)`);
  }
  if (query !== "" && options.allowQuery !== true) throw new Error(`${name}: não pode ter query`);
  // (A query já foi recusada acima: o `originOnly` nunca vem com `allowQuery`.)
  if (options.originOnly === true && path !== "") {
    throw new Error(`${name}: precisa ser só esquema, host e porta (sem caminho)`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name}: ${URL_FORM}`);
  }
  // Se o parser muda o host (`0x7f.1`), a porta (a padrão some) ou o caminho
  // (`/a/../b`), a grafia não era canônica.
  const same =
    parsed.hostname === host &&
    parsed.port === (port ?? "") &&
    parsed.pathname + parsed.search === `${path === "" ? "/" : path}${query}`;
  if (!same) throw new Error(`${name}: ${URL_FORM}`);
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
    phoneRateMax: integer(env, "TRELLIS_PHONE_RATE_MAX", MAX_ENTRIES),
    phoneRateWindowMs: integer(env, "TRELLIS_PHONE_RATE_WINDOW_MS", MAX_TTL_MS),
    phoneBodyMaxBytes: integer(env, "TRELLIS_PHONE_BODY_MAX_BYTES", MAX_BODY_BYTES_LIMIT),
    verifyTimeoutMs: integer(env, "TRELLIS_VERIFY_TIMEOUT_MS", MAX_PHONE_TIMEOUT_MS),
    readTimeoutMs: integer(env, "TRELLIS_READ_TIMEOUT_MS", MAX_PHONE_TIMEOUT_MS),
    httpHeadersTimeoutMs: integer(env, "TRELLIS_HTTP_HEADERS_TIMEOUT_MS", MAX_PHONE_TIMEOUT_MS),
    httpRequestTimeoutMs: integer(env, "TRELLIS_HTTP_REQUEST_TIMEOUT_MS", MAX_HTTP_REQUEST_TIMEOUT_MS),
    httpMaxConnections: integer(env, "TRELLIS_HTTP_MAX_CONNECTIONS", MAX_ENTRIES),
  };
  // O desafio NÃO é reconferido depois do `await` do verificador (o `take` confere a
  // expiração só no início): um POST aceito no último instante do TTL ainda aprova até
  // `verifyTimeoutMs` depois, então a janela efetiva é TTL + prazo do verificador. A regra
  // só limita esse excesso a menos de um TTL; ela não o elimina. Ler o corpo além do
  // TTL também não faz sentido (o nonce nem estaria mais válido).
  if (config.verifyTimeoutMs >= config.challengeTtlMs) {
    throw new Error("TRELLIS_VERIFY_TIMEOUT_MS: precisa ser menor que TRELLIS_CHALLENGE_TTL_MS");
  }
  if (config.readTimeoutMs > config.challengeTtlMs) {
    throw new Error("TRELLIS_READ_TIMEOUT_MS: não pode passar de TRELLIS_CHALLENGE_TTL_MS");
  }
  // O `requestTimeout` do Node abrange a requisição inteira, cabeçalhos incluídos; e o
  // corpo do celular é lido dentro dele (um `readTimeoutMs` maior seria cortado antes).
  if (config.httpHeadersTimeoutMs > config.httpRequestTimeoutMs) {
    throw new Error(
      "TRELLIS_HTTP_HEADERS_TIMEOUT_MS: não pode passar de TRELLIS_HTTP_REQUEST_TIMEOUT_MS",
    );
  }
  if (config.readTimeoutMs >= config.httpRequestTimeoutMs) {
    throw new Error("TRELLIS_READ_TIMEOUT_MS: não pode passar de TRELLIS_HTTP_REQUEST_TIMEOUT_MS");
  }
  if (rpcRaw !== undefined) config.rpcUrl = url("TRELLIS_RPC_URL", rpcRaw, { allowQuery: true });
  // A ponte só fala HTTP: um issuer https só existe atrás de proxy TLS. Sem
  // `proxy` ligado o `Secure` dos cookies não sairia (o erro provável do operador).
  if (config.issuer.startsWith("https:") && !config.behindProxy) {
    throw new Error("TRELLIS_BEHIND_PROXY: issuer https exige true (a ponte só fala HTTP)");
  }
  return redacted(config);
}
