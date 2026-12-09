import { generateKeyPairSync } from "node:crypto";
import { loadConfig } from "../src/config.js";
import type { BridgeConfig, Env } from "../src/config.js";

export const CLIENT_SECRET = "segredo-do-cliente-so-para-teste-0123456789";
export const COOKIE_KEY = "chave-de-cookie-so-para-teste-0123456789abcdef";
export const REDIRECT_URI = "https://forge.example.invalid/user/oauth2/trellis/callback";

// Chave RSA real (RS256 é o padrão do id_token no oidc-provider). Gerada uma vez
// por processo de teste; nunca vai para o repo nem para log.
function makeJwks(): { keys: Array<Record<string, unknown>> } {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = privateKey.export({ format: "jwk" });
  return { keys: [{ ...jwk, kid: "teste-1", use: "sig", alg: "RS256" }] };
}
export const JWKS = makeJwks();

export function validEnv(overrides: Env = {}): Env {
  return {
    TRELLIS_ISSUER: "https://ponte.example.invalid",
    TRELLIS_ORIGIN: "https://ponte.example.invalid",
    TRELLIS_NETWORK: "base-sepolia",
    TRELLIS_CLIENT_ID: "forgejo",
    TRELLIS_CLIENT_SECRET: CLIENT_SECRET,
    TRELLIS_REDIRECT_URI: REDIRECT_URI,
    TRELLIS_JWKS: JSON.stringify(JWKS),
    TRELLIS_COOKIE_KEYS: COOKIE_KEY,
    TRELLIS_ALLOWLIST: "8010,9007199254740993",
    TRELLIS_EMAIL_DOMAIN: "truthid.invalid",
    TRELLIS_CHALLENGE_TTL_MS: "30000",
    TRELLIS_SESSION_TTL_S: "300",
    TRELLIS_INTERACTION_TTL_S: "600",
    // issuer https exige proxy TLS (a ponte só fala HTTP): ver "https sem proxy".
    TRELLIS_BEHIND_PROXY: "true",
    TRELLIS_PHONE_RATE_MAX: "30",
    TRELLIS_PHONE_RATE_WINDOW_MS: "60000",
    TRELLIS_PHONE_BODY_MAX_BYTES: "8192",
    TRELLIS_VERIFY_TIMEOUT_MS: "10000",
    TRELLIS_READ_TIMEOUT_MS: "12000", // distinto do verify: uma troca entre os dois não passa
    TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "10000",
    TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "30000",
    TRELLIS_HTTP_MAX_CONNECTIONS: "256",
    ...overrides,
  };
}

export function validConfig(overrides: Env = {}): BridgeConfig {
  return loadConfig(validEnv(overrides));
}
