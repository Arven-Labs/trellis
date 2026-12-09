import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import type { Env } from "../src/config.js";
import { validEnv } from "./config-helpers.js";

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

// Tetos copiados do código (limits.ts: MAX_ENTRIES, MAX_TTL_MS, MAX_BODY_BYTES_LIMIT e
// MAX_PHONE_TIMEOUT_MS).
const LIMITES = [
  ["TRELLIS_PHONE_RATE_MAX", 100_000],
  ["TRELLIS_PHONE_RATE_WINDOW_MS", 3_600_000],
  ["TRELLIS_PHONE_BODY_MAX_BYTES", 65_536],
  // Prazos têm teto próprio de 60 s (achado 3 do auditor): uma conexão lenta ou um
  // RPC pendurado seguram socket e memória por até esse tempo.
  ["TRELLIS_VERIFY_TIMEOUT_MS", 60_000],
  ["TRELLIS_READ_TIMEOUT_MS", 60_000],
  // Servidor HTTP (2b-2b): cabeçalhos 60 s, requisição inteira 300 s (os padrões do
  // Node), conexões simultâneas até MAX_ENTRIES.
  ["TRELLIS_HTTP_HEADERS_TIMEOUT_MS", 60_000],
  ["TRELLIS_HTTP_REQUEST_TIMEOUT_MS", 300_000],
  ["TRELLIS_HTTP_MAX_CONNECTIONS", 100_000],
] as const;

describe("loadConfig: limites do endpoint do celular", () => {
  it("lê as cinco variáveis como números", () => {
    const config = loadConfig(validEnv());
    expect({
      rate: config.phoneRateMax,
      janela: config.phoneRateWindowMs,
      corpo: config.phoneBodyMaxBytes,
      verify: config.verifyTimeoutMs,
      leitura: config.readTimeoutMs,
    }).toEqual({ rate: 30, janela: 60_000, corpo: 8_192, verify: 10_000, leitura: 12_000 });
  });

  it("cada variável é obrigatória e recusa NaN, zero, negativo, decimal, formato torto e acima do teto", () => {
    const casos: Array<[string, Env]> = [];
    // TTL do desafio no máximo: sem isso a regra cruzada (verify/read vs TTL de 30 s)
    // recusaria "60001" por outro motivo, e o teto próprio dos prazos ficaria sem prova.
    // Idem para `headers <= request` e `read <= request`: a requisição no teto (300 s).
    const TTL_MAX = {
      TRELLIS_CHALLENGE_TTL_MS: "3600000",
      TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "300000",
    };
    for (const [chave, teto] of LIMITES) {
      casos.push([`${chave} ausente`, { ...TTL_MAX, [chave]: undefined }]);
      for (const ruim of ["NaN", "0", "-1", "1.5", "abc", "", `${teto + 1}`, "Infinity", "1e3", "0x10", " 5", "05", "+5"]) {
        casos.push([`${chave}=${ruim}`, { ...TTL_MAX, [chave]: ruim }]);
      }
    }
    expect(naoLancaram(casos)).toEqual([]);
  });

  it("o teto exato de cada variável passa (controle da recusa acima)", () => {
    const config = loadConfig(
      validEnv({
        TRELLIS_CHALLENGE_TTL_MS: "3600000",
        TRELLIS_PHONE_RATE_MAX: "100000",
        TRELLIS_PHONE_RATE_WINDOW_MS: "3600000",
        TRELLIS_PHONE_BODY_MAX_BYTES: "65536",
        TRELLIS_VERIFY_TIMEOUT_MS: "60000",
        TRELLIS_READ_TIMEOUT_MS: "60000",
        TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "60000",
        TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "300000",
        TRELLIS_HTTP_MAX_CONNECTIONS: "100000",
      }),
    );
    expect([
      config.phoneRateMax,
      config.phoneRateWindowMs,
      config.phoneBodyMaxBytes,
      config.verifyTimeoutMs,
      config.readTimeoutMs,
      config.httpHeadersTimeoutMs,
      config.httpRequestTimeoutMs,
      config.httpMaxConnections,
    ]).toEqual([100_000, 3_600_000, 65_536, 60_000, 60_000, 60_000, 300_000, 100_000]);
  });

  it("lê as três variáveis do servidor HTTP como números", () => {
    const config = loadConfig(validEnv());
    expect({
      cabecalhos: config.httpHeadersTimeoutMs,
      requisicao: config.httpRequestTimeoutMs,
      conexoes: config.httpMaxConnections,
    }).toEqual({ cabecalhos: 10_000, requisicao: 30_000, conexoes: 256 });
  });

  it("regra cruzada do servidor: cabeçalhos <= requisição, e a leitura do celular <= requisição", () => {
    const TTL_MAX = { TRELLIS_CHALLENGE_TTL_MS: "3600000" };
    const base = { ...TTL_MAX, TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "20000" };
    // No limite exato passa (controle); 1 ms acima, não.
    expect(loadConfig(validEnv({ ...base, TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "20000" })).httpHeadersTimeoutMs).toBe(20_000);
    expect(loadConfig(validEnv({ ...base, TRELLIS_READ_TIMEOUT_MS: "20000" })).readTimeoutMs).toBe(20_000);
    const casos: Array<[string, Env, string]> = [
      ["headers > request", { ...base, TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "20001" }, "TRELLIS_HTTP_HEADERS_TIMEOUT_MS"],
      ["read > request", { ...base, TRELLIS_READ_TIMEOUT_MS: "20001" }, "TRELLIS_READ_TIMEOUT_MS"],
    ];
    const errados: string[] = [];
    for (const [nome, env, variavel] of casos) {
      try {
        loadConfig(validEnv(env));
        errados.push(`${nome}: não lançou`);
      } catch (erro) {
        const msg = String((erro as Error).message);
        if (!msg.startsWith(variavel) || !msg.includes("TRELLIS_HTTP_REQUEST_TIMEOUT_MS")) {
          errados.push(`${nome}: ${msg}`);
        }
      }
    }
    expect(errados).toEqual([]);
  });

  it("regra cruzada: o prazo do verificador é MENOR que o TTL do desafio, e o de leitura não o passa", () => {
    const base = { TRELLIS_CHALLENGE_TTL_MS: "30000" };
    expect(loadConfig(validEnv({ ...base, TRELLIS_VERIFY_TIMEOUT_MS: "29999" })).verifyTimeoutMs).toBe(29_999);
    expect(loadConfig(validEnv({ ...base, TRELLIS_READ_TIMEOUT_MS: "30000" })).readTimeoutMs).toBe(30_000);
    const casos: Array<[string, Env, string]> = [
      ["verify == TTL", { ...base, TRELLIS_VERIFY_TIMEOUT_MS: "30000" }, "TRELLIS_VERIFY_TIMEOUT_MS"],
      ["verify > TTL", { ...base, TRELLIS_VERIFY_TIMEOUT_MS: "30001" }, "TRELLIS_VERIFY_TIMEOUT_MS"],
      ["read > TTL", { ...base, TRELLIS_READ_TIMEOUT_MS: "30001" }, "TRELLIS_READ_TIMEOUT_MS"],
    ];
    const errados: string[] = [];
    for (const [nome, env, variavel] of casos) {
      try {
        loadConfig(validEnv(env));
        errados.push(`${nome}: não lançou`);
      } catch (erro) {
        const msg = String((erro as Error).message);
        // A mensagem aponta a variável certa e a regra (TTL do desafio), não o valor.
        if (!msg.startsWith(variavel) || !msg.includes("TRELLIS_CHALLENGE_TTL_MS")) {
          errados.push(`${nome}: ${msg}`);
        }
      }
    }
    expect(errados).toEqual([]);
  });

  it("a mensagem de erro cita só o nome da variável", () => {
    const mensagens: string[] = [];
    for (const [chave] of LIMITES) {
      try {
        loadConfig(validEnv({ [chave]: "valor-secreto-xyz" }));
      } catch (erro) {
        mensagens.push(String((erro as Error).message));
      }
    }
    expect(mensagens).toHaveLength(LIMITES.length); // premissa: todas lançaram
    expect(mensagens.filter((m) => m.includes("valor-secreto-xyz"))).toEqual([]);
    expect(mensagens.map((m) => m.split(":")[0])).toEqual(LIMITES.map(([chave]) => chave));
  });
});
