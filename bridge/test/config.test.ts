import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import type { Env } from "../src/config.js";
import { CLIENT_SECRET, COOKIE_KEY, JWKS, REDIRECT_URI, validEnv } from "./config-helpers.js";

// Cada caso é uma entrada que deve fazer a ponte NÃO subir. O teste coleta os
// casos que NÃO lançaram (em vez de parar no primeiro), para o log dizer quais.
function naoLancaram(casos: Array<[string, Env]>): string[] {
  const falhas: string[] = [];
  for (const [nome, overrides] of casos) {
    try {
      loadConfig(validEnv(overrides));
      falhas.push(nome);
    } catch {
      // esperado
    }
  }
  return falhas;
}

const SO_PUBLICA = (() => {
  const { d: _d, p: _p, q: _q, dp: _dp, dq: _dq, qi: _qi, ...publica } = JWKS.keys[0] as Record<
    string,
    unknown
  >;
  return { keys: [publica] };
})();

describe("loadConfig: entrada válida", () => {
  it("carrega todos os campos e a lista de permitidos pelo valor decimal", () => {
    const config = loadConfig(validEnv());
    expect(config.issuer).toBe("https://ponte.example.invalid");
    expect(config.origin).toBe("https://ponte.example.invalid");
    expect(config.network).toBe("base-sepolia");
    expect(config.clientId).toBe("forgejo");
    expect(config.clientSecret).toBe(CLIENT_SECRET);
    expect(config.redirectUri).toBe(REDIRECT_URI);
    expect(config.jwks).toEqual(JWKS);
    expect(config.cookieKeys).toEqual([COOKIE_KEY]);
    expect(config.emailDomain).toBe("truthid.invalid");
    expect(config.challengeTtlMs).toBe(30_000);
    expect(config.sessionTtlSeconds).toBe(300);
    expect(config.interactionTtlSeconds).toBe(600);
    expect(config.allowlist.has(8010n)).toBe(true);
    expect(config.allowlist.has(9007199254740993n)).toBe(true);
    expect(config.allowlist.has(8011n)).toBe(false);
    expect(config.rpcUrl).toBeUndefined();
  });

  it("aceita http só em localhost e 127.0.0.1, e lista vazia nega todos", () => {
    const config = loadConfig(
      validEnv({
        TRELLIS_ISSUER: "http://127.0.0.1:3000",
        TRELLIS_ORIGIN: "http://localhost:3000",
        TRELLIS_REDIRECT_URI: "http://127.0.0.1:4000/cb",
        TRELLIS_ALLOWLIST: "",
      }),
    );
    expect(config.issuer).toBe("http://127.0.0.1:3000");
    expect(config.allowlist.has(8010n)).toBe(false);
  });

  it("guarda o rpcUrl quando ele vem", () => {
    const config = loadConfig(validEnv({ TRELLIS_RPC_URL: "https://rpc.example.invalid" }));
    expect(config.rpcUrl).toBe("https://rpc.example.invalid");
  });
});

describe("loadConfig: a ponte não sobe", () => {
  it("sem chave de assinatura utilizável (nada de chave de desenvolvimento)", () => {
    expect(
      naoLancaram([
        ["jwks ausente", { TRELLIS_JWKS: undefined }],
        ["jwks vazio", { TRELLIS_JWKS: "" }],
        ["jwks não é JSON", { TRELLIS_JWKS: "{não é json" }],
        ["jwks sem keys", { TRELLIS_JWKS: "{}" }],
        ["jwks com keys vazio", { TRELLIS_JWKS: JSON.stringify({ keys: [] }) }],
        ["jwks só com chave pública", { TRELLIS_JWKS: JSON.stringify(SO_PUBLICA) }],
      ]),
    ).toEqual([]);
  });

  it("sem chaves de cookie boas", () => {
    expect(
      naoLancaram([
        ["cookie ausente", { TRELLIS_COOKIE_KEYS: undefined }],
        ["cookie vazio", { TRELLIS_COOKIE_KEYS: "" }],
        ["cookie com 31 caracteres", { TRELLIS_COOKIE_KEYS: "x".repeat(31) }],
        ["uma boa e uma curta", { TRELLIS_COOKIE_KEYS: `${COOKIE_KEY},curta` }],
      ]),
    ).toEqual([]);
  });

  it("aceita cookie de exatamente 32 caracteres e várias chaves (rotação)", () => {
    const config = loadConfig(
      validEnv({ TRELLIS_COOKIE_KEYS: `${"x".repeat(32)},${COOKIE_KEY}` }),
    );
    expect(config.cookieKeys).toEqual(["x".repeat(32), COOKIE_KEY]);
  });

  it("sem id ou segredo do cliente, ou sem redirect_uri", () => {
    expect(
      naoLancaram([
        ["segredo ausente", { TRELLIS_CLIENT_SECRET: undefined }],
        ["segredo vazio", { TRELLIS_CLIENT_SECRET: "" }],
        ["id ausente", { TRELLIS_CLIENT_ID: undefined }],
        ["redirect ausente", { TRELLIS_REDIRECT_URI: undefined }],
      ]),
    ).toEqual([]);
  });

  it("com a rede ausente ou fora das duas conhecidas (a rede não tem padrão)", () => {
    expect(
      naoLancaram([
        ["rede ausente", { TRELLIS_NETWORK: undefined }],
        ["rede vazia", { TRELLIS_NETWORK: "" }],
        ["mainnet sem prefixo", { TRELLIS_NETWORK: "mainnet" }],
        ["caixa diferente", { TRELLIS_NETWORK: "Base-Sepolia" }],
      ]),
    ).toEqual([]);
    expect(loadConfig(validEnv({ TRELLIS_NETWORK: "base-mainnet" })).network).toBe("base-mainnet");
  });

  it("com domínio de e-mail que não é .invalid", () => {
    expect(
      naoLancaram([
        ["domínio ausente", { TRELLIS_EMAIL_DOMAIN: undefined }],
        ["domínio real", { TRELLIS_EMAIL_DOMAIN: "example.com" }],
        ["termina parecido", { TRELLIS_EMAIL_DOMAIN: "truthid.invalid.com" }],
        ["só o sufixo", { TRELLIS_EMAIL_DOMAIN: ".invalid" }],
      ]),
    ).toEqual([]);
  });

  it("sem lista de permitidos configurada, ou com entrada fora do decimal canônico", () => {
    expect(
      naoLancaram([
        ["lista ausente", { TRELLIS_ALLOWLIST: undefined }],
        ["zero à esquerda", { TRELLIS_ALLOWLIST: "08010" }],
        ["negativo", { TRELLIS_ALLOWLIST: "-1" }],
        ["não numérico", { TRELLIS_ALLOWLIST: "8010,abc" }],
      ]),
    ).toEqual([]);
  });

  it("com TTL ausente, NaN, zero, negativo, decimal ou acima do teto", () => {
    const chaves = [
      ["TRELLIS_CHALLENGE_TTL_MS", "3600000"],
      ["TRELLIS_SESSION_TTL_S", "3600"],
      ["TRELLIS_INTERACTION_TTL_S", "3600"],
    ] as const;
    const casos: Array<[string, Env]> = [];
    for (const [chave, teto] of chaves) {
      casos.push([`${chave} ausente`, { [chave]: undefined }]);
      for (const ruim of ["NaN", "0", "-1", "1.5", "abc", "", `${Number(teto) + 1}`, "Infinity"]) {
        casos.push([`${chave}=${ruim}`, { [chave]: ruim }]);
      }
    }
    expect(naoLancaram(casos)).toEqual([]);
    // O teto exato passa (controle, para a recusa acima não ser por outro motivo).
    const config = loadConfig(
      validEnv({
        TRELLIS_CHALLENGE_TTL_MS: "3600000",
        TRELLIS_SESSION_TTL_S: "3600",
        TRELLIS_INTERACTION_TTL_S: "3600",
      }),
    );
    expect(config.challengeTtlMs).toBe(3_600_000);
  });

  it("com issuer, origin, redirect_uri ou rpcUrl em http fora de localhost, ou que não são URL", () => {
    const casos: Array<[string, Env]> = [];
    for (const chave of ["TRELLIS_ISSUER", "TRELLIS_ORIGIN", "TRELLIS_REDIRECT_URI"]) {
      casos.push([`${chave} ausente`, { [chave]: undefined }]);
      casos.push([`${chave} http em outro host`, { [chave]: "http://ponte.example.invalid" }]);
      casos.push([`${chave} não é URL`, { [chave]: "ponte" }]);
      casos.push([`${chave} com localhost no meio do host`, { [chave]: "http://localhost.evil.invalid" }]);
    }
    casos.push(["rpcUrl http em outro host", { TRELLIS_RPC_URL: "http://rpc.example.invalid" }]);
    casos.push(["rpcUrl não é URL", { TRELLIS_RPC_URL: "rpc" }]);
    expect(naoLancaram(casos)).toEqual([]);
  });

  it("e a mensagem do erro nunca traz o segredo do cliente nem as chaves de cookie", () => {
    let mensagem = "";
    try {
      loadConfig(validEnv({ TRELLIS_NETWORK: "rede-errada" }));
    } catch (erro) {
      mensagem = String(erro);
    }
    // Premissa: lançou mesmo, por causa da rede.
    expect(mensagem).not.toBe("");
    expect(mensagem).not.toContain(CLIENT_SECRET);
    expect(mensagem).not.toContain(COOKIE_KEY);
  });
});
