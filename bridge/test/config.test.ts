import { inspect } from "node:util";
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

const LOCAL: Env = {
  TRELLIS_ISSUER: "http://127.0.0.1:3000",
  TRELLIS_ORIGIN: "http://127.0.0.1:3000",
};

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
    expect(config.behindProxy).toBe(true);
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

  it("aceita cookie de exatamente 32 caracteres variados e várias chaves (rotação)", () => {
    const trinta2 = "abcdefghijklmnopqrstuvwxyz012345";
    expect(trinta2).toHaveLength(32);
    const config = loadConfig(validEnv({ TRELLIS_COOKIE_KEYS: `${trinta2},${COOKIE_KEY}` }));
    expect(config.cookieKeys).toEqual([trinta2, COOKIE_KEY]);
  });

  it("sem força mínima: chave de cookie ou segredo do cliente repetitivos", () => {
    expect(
      naoLancaram([
        ["cookie de um caractere só", { TRELLIS_COOKIE_KEYS: "x".repeat(32) }],
        ["cookie com 2 símbolos", { TRELLIS_COOKIE_KEYS: "ab".repeat(16) }],
        ["cookie 64 vezes o mesmo", { TRELLIS_COOKIE_KEYS: "a".repeat(64) }],
        // 35 caracteres e 7 símbolos distintos: só o limite de símbolos recusa.
        ["cookie com 7 símbolos", { TRELLIS_COOKIE_KEYS: "abcdefg".repeat(5) }],
        ["segredo com 7 símbolos", { TRELLIS_CLIENT_SECRET: "abcdefg".repeat(5) }],
        ["uma boa e uma repetitiva", { TRELLIS_COOKIE_KEYS: `${COOKIE_KEY},${"z".repeat(40)}` }],
        ["segredo de 1 caractere", { TRELLIS_CLIENT_SECRET: "a" }],
        ["segredo de 31 caracteres", { TRELLIS_CLIENT_SECRET: "abcdefghijklmnopqrstuvwxyz01234" }],
        ["segredo de 40 iguais", { TRELLIS_CLIENT_SECRET: "q".repeat(40) }],
      ]),
    ).toEqual([]);
    // Controle: o limite (32 caracteres com 8 símbolos distintos ou mais) é aceito.
    const limite = "abcdefgh".repeat(4);
    const config = loadConfig(
      validEnv({ TRELLIS_COOKIE_KEYS: limite, TRELLIS_CLIENT_SECRET: limite }),
    );
    expect(config.clientSecret).toBe(limite);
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
    const mainnet = loadConfig(
      validEnv({ TRELLIS_NETWORK: "base-mainnet", TRELLIS_RPC_URL: "https://rpc.example.invalid" }),
    );
    expect(mainnet.network).toBe("base-mainnet");
  });

  it("em base-mainnet exige o rpcUrl (o RPC é parte da base confiável)", () => {
    expect(
      naoLancaram([["mainnet sem rpcUrl", { TRELLIS_NETWORK: "base-mainnet" }]]),
    ).toEqual([]);
    // Controle: em sepolia o rpcUrl continua opcional.
    expect(loadConfig(validEnv()).rpcUrl).toBeUndefined();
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
      // "1e3", "0x10", " 5", "05" e "+5" viram inteiros seguros em `Number()`: só o formato decimal os recusa.
      for (const ruim of [
        "NaN",
        "0",
        "-1",
        "1.5",
        "abc",
        "",
        `${Number(teto) + 1}`,
        "Infinity",
        "1e3",
        "0x10",
        " 5",
        "05",
        "+5",
      ]) {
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

  it("com URL suja: userinfo, query, fragmento, espaço, controle, barra invertida, host disfarçado de localhost", () => {
    const sujas = [
      "https://u:p@ponte.example.invalid",
      "https://u@ponte.example.invalid",
      "http://evil@localhost",
      "http://localhost@evil.invalid",
      "http://127.0.0.1.evil.invalid",
      "http://localhost.",
      "http://[::1]:3000",
      "https://ponte.example.invalid/?a=1",
      "https://ponte.example.invalid/#frag",
      " https://ponte.example.invalid",
      "https://ponte.example.invalid ",
      "https://ponte.example.invalid\n",
      "http://local\thost",
      "http://localhost\\@evil.invalid",
      // Forma que o `new URL` reescreve ou descarta, mas o texto cru guardaria:
      "https:ponte.example.invalid",
      "https:/ponte.example.invalid",
      "https://@ponte.example.invalid",
      "https://:@ponte.example.invalid",
      "https://ponte.example.invalid:/",
      "https://ponte.example.invalid​",
      "https://ponte.example.invalid/%zz",
      "https://ponte.example.invalid/#",
      "https://ponte.example.invalid/?",
      "https://ponte.example.invalid/a/../b",
      // Não canônicas: um valor, uma grafia (o `iss` e a redirect_uri casam byte a byte).
      "https://ponte.example.invalid:443",
      "HTTPS://ponte.example.invalid",
      "https://Ponte.example.invalid",
      "https://münchen.example.invalid",
      "http://LOCALHOST:3000",
      "http://0x7f.1",
      "http://127.1",
      "http://2130706433",
      // O parser reescreve o host (só o `same` do hostname recusa estes, são https):
      "https://0x7f.1",
      "https://1.2.3",
      "https://123",
      // Porta: `:0` o parser aceita (só o `[1-9]` da regex recusa); 65536 e 99999 só o `new URL` recusa.
      "https://ponte.example.invalid:0",
      "https://ponte.example.invalid:65536",
      "https://ponte.example.invalid:99999",
      // Host que não é DNS válido (rótulo vazio, hífen na ponta, rótulo de 64, host de 263).
      "https://a..invalid",
      "https://a-.invalid",
      "https://-a.invalid",
      `https://${"a".repeat(64)}.invalid`,
      `https://${`${"a".repeat(63)}.`.repeat(4)}invalid`,
      // Percent-encoding incompleto e caracteres que o parser reescreve no caminho.
      "https://ponte.example.invalid/%2",
      "https://ponte.example.invalid/a%",
      // (`/^` NÃO entra: o parser do Node 22 do CI não o reescreve; o do Node 26 sim.
      // Medido no CI, run 48131774429. O `same` depende da versão do parser.)
      "https://ponte.example.invalid/{x}",
    ];
    const casos: Array<[string, Env]> = [];
    for (const chave of ["TRELLIS_ISSUER", "TRELLIS_ORIGIN", "TRELLIS_REDIRECT_URI"]) {
      for (const suja of sujas) casos.push([`${chave} ${JSON.stringify(suja)}`, { [chave]: suja }]);
    }
    // O origin é só esquema + host (+ porta): com caminho ou barra final, não é origin.
    casos.push(["origin com caminho", { TRELLIS_ORIGIN: "https://ponte.example.invalid/x" }]);
    casos.push(["origin com barra final", { TRELLIS_ORIGIN: "https://ponte.example.invalid/" }]);
    // O rpcUrl pode ter query (algumas chaves de provedor vão nela), mas não userinfo nem fragmento.
    casos.push(["rpcUrl com userinfo", { TRELLIS_RPC_URL: "https://u:p@rpc.example.invalid" }]);
    casos.push(["rpcUrl com fragmento", { TRELLIS_RPC_URL: "https://rpc.example.invalid/#x" }]);
    casos.push(["rpcUrl com espaço", { TRELLIS_RPC_URL: "https://rpc.example.invalid/a b" }]);
    casos.push(["rpcUrl com barra invertida", { TRELLIS_RPC_URL: "https://rpc.example.invalid/a\\b" }]);
    casos.push(["rpcUrl com query vazia", { TRELLIS_RPC_URL: "https://rpc.example.invalid/?" }]);
    casos.push(["rpcUrl em forma não canônica", { TRELLIS_RPC_URL: "https://Rpc.example.invalid" }]);
    // A query do rpcUrl passa pela regex, mas o parser a reescreve (`<` vira `%3C`): só o `same` do `search` recusa.
    casos.push(["rpcUrl com < na query", { TRELLIS_RPC_URL: "https://rpc.example.invalid/?<" }]);
    casos.push(["rpcUrl com ' na query", { TRELLIS_RPC_URL: "https://rpc.example.invalid/?'" }]);
    casos.push(["rpcUrl vazio", { TRELLIS_RPC_URL: "" }]);
    expect(naoLancaram(casos)).toEqual([]);
    // Controles: o que é legítimo continua passando.
    const ok = loadConfig(
      validEnv({
        TRELLIS_REDIRECT_URI: "https://forge.example.invalid:8443/user/oauth2/trellis/callback",
        TRELLIS_RPC_URL: "https://rpc.example.invalid/v1/abc?k=1",
      }),
    );
    expect(ok.rpcUrl).toBe("https://rpc.example.invalid/v1/abc?k=1");
    // Controles do limite: a porta mais alta e o host de 63 caracteres por rótulo passam.
    expect(
      loadConfig(validEnv({ TRELLIS_REDIRECT_URI: "https://forge.example.invalid:65535/cb" })).redirectUri,
    ).toBe("https://forge.example.invalid:65535/cb");
    const rotulo63 = `https://${"a".repeat(63)}.invalid`;
    expect(loadConfig(validEnv({ TRELLIS_REDIRECT_URI: rotulo63 })).redirectUri).toBe(rotulo63);
  });

  it("TRELLIS_BEHIND_PROXY é obrigatório e só aceita true ou false, em minúsculas", () => {
    expect(
      naoLancaram([
        ["ausente", { TRELLIS_BEHIND_PROXY: undefined }],
        ["vazio", { TRELLIS_BEHIND_PROXY: "" }],
        ["TRUE", { TRELLIS_BEHIND_PROXY: "TRUE" }],
        ["1", { TRELLIS_BEHIND_PROXY: "1" }],
        ["yes", { TRELLIS_BEHIND_PROXY: "yes" }],
        ["true com espaço", { TRELLIS_BEHIND_PROXY: "true " }],
      ]),
    ).toEqual([]);
    expect(loadConfig(validEnv({ TRELLIS_BEHIND_PROXY: "true" })).behindProxy).toBe(true);
    expect(loadConfig(validEnv({ ...LOCAL, TRELLIS_BEHIND_PROXY: "false" })).behindProxy).toBe(false);
  });

  // A ponte só fala HTTP: um issuer https só existe atrás de proxy TLS. Sem
  // `TRELLIS_BEHIND_PROXY=true` os cookies sairiam sem `Secure`.
  it("https sem proxy: issuer https com TRELLIS_BEHIND_PROXY=false não sobe", () => {
    expect(
      naoLancaram([["issuer https e proxy false", { TRELLIS_BEHIND_PROXY: "false" }]]),
    ).toEqual([]);
    // Controles: https com proxy, e http local com ou sem proxy, sobem.
    expect(loadConfig(validEnv({ TRELLIS_BEHIND_PROXY: "true" })).issuer).toMatch(/^https:/);
    expect(loadConfig(validEnv({ ...LOCAL, TRELLIS_BEHIND_PROXY: "false" })).issuer).toMatch(/^http:/);
    expect(loadConfig(validEnv({ ...LOCAL, TRELLIS_BEHIND_PROXY: "true" })).issuer).toMatch(/^http:/);
  });
});

describe("loadConfig: nenhum erro cita valor de segredo", () => {
  // Cada caso põe um marcador reconhecível no valor que causa o erro; a mensagem
  // não pode conter o marcador nem o segredo do cliente nem a chave de cookie boa.
  const MARCADOR = "MARCADOR-SECRETO-9f3a";
  const chaveSemD = JSON.stringify({ keys: [{ kty: "RSA", n: MARCADOR, e: "AQAB" }] });
  const casos: Array<[string, Env]> = [
    ["rede", { TRELLIS_NETWORK: MARCADOR }],
    ["jwks que não é JSON", { TRELLIS_JWKS: `{não é json ${MARCADOR}` }],
    ["jwks com chave sem d", { TRELLIS_JWKS: chaveSemD }],
    ["jwks sem keys", { TRELLIS_JWKS: JSON.stringify({ outra: MARCADOR }) }],
    ["cookie curto", { TRELLIS_COOKIE_KEYS: MARCADOR }],
    ["cookie bom e outro curto", { TRELLIS_COOKIE_KEYS: `${COOKIE_KEY},${MARCADOR}` }],
    ["segredo do cliente curto", { TRELLIS_CLIENT_SECRET: MARCADOR }],
    ["lista de permitidos", { TRELLIS_ALLOWLIST: `8010,${MARCADOR}` }],
    ["TTL", { TRELLIS_SESSION_TTL_S: MARCADOR }],
    ["proxy", { TRELLIS_BEHIND_PROXY: MARCADOR }],
    ["domínio de e-mail", { TRELLIS_EMAIL_DOMAIN: MARCADOR }],
    ["issuer", { TRELLIS_ISSUER: `https://u:${MARCADOR}@ponte.example.invalid` }],
    ["rpcUrl", { TRELLIS_RPC_URL: `https://u:${MARCADOR}@rpc.example.invalid` }],
    // Passa pela regex e só o `new URL` recusa: o TypeError dele carrega o texto cru
    // em `input`, então o `catch` precisa descartá-lo (a chave do provedor vai na query).
    ["rpcUrl com porta inválida", { TRELLIS_RPC_URL: `https://rpc.example.invalid:99999/?k=${MARCADOR}` }],
  ];

  it("a mensagem de cada erro não traz o marcador, o segredo do cliente nem as chaves de cookie", () => {
    const vazaram: string[] = [];
    const naoLancaram: string[] = [];
    for (const [nome, overrides] of casos) {
      let mensagem: string | undefined;
      try {
        loadConfig(validEnv(overrides));
      } catch (erro) {
        // `inspect` mostra também as propriedades do erro (o `input` do TypeError do URL).
        mensagem = `${String(erro)}\n${inspect(erro)}`;
      }
      if (mensagem === undefined) {
        naoLancaram.push(nome); // premissa do caso: o erro existe
      } else if (
        [MARCADOR, CLIENT_SECRET, COOKIE_KEY].some((segredo) => mensagem?.includes(segredo))
      ) {
        vazaram.push(nome);
      }
    }
    expect({ naoLancaram, vazaram }).toEqual({ naoLancaram: [], vazaram: [] });
  });
});

describe("BridgeConfig: o objeto não vaza segredo em log", () => {
  it("JSON.stringify e util.inspect não mostram segredo do cliente, chaves de cookie nem a chave privada", () => {
    const config = loadConfig(validEnv());
    const privado = String((JWKS.keys[0] as Record<string, unknown>)["d"]);
    expect(privado.length).toBeGreaterThan(100); // premissa: existe uma chave privada
    const textos = [
      JSON.stringify(config),
      JSON.stringify({ cfg: config }),
      inspect(config, { depth: 10 }),
      inspect(config, { showHidden: true }),
    ];
    const vazaram = textos.filter((texto) =>
      [CLIENT_SECRET, COOKIE_KEY, privado].some((segredo) => texto.includes(segredo)),
    );
    expect(vazaram).toEqual([]);
    // Os campos continuam legíveis por código.
    expect(config.clientSecret).toBe(CLIENT_SECRET);
  });

  // LIMITE CONHECIDO (decidido pelo dono em 2026-12-08, escrito aqui para não parecer
  // garantia): a redação cobre só `JSON.stringify` e `util.inspect`. Spread,
  // `Object.keys` e `structuredClone` copiam os campos, e um logger estruturado
  // que faça isso imprimiria o segredo. A regra é logar só contagens (ADR 0006).
  it("limite conhecido: spread e structuredClone ainda expõem os campos", () => {
    const config = loadConfig(validEnv());
    expect({ ...config }.clientSecret).toBe(CLIENT_SECRET);
    expect(structuredClone({ ...config }).clientSecret).toBe(CLIENT_SECRET);
    expect(Object.keys(config)).toContain("clientSecret");
  });
});
