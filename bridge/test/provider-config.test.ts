import { describe, expect, it } from "vitest";
import { accountClaims, buildProviderConfiguration } from "../src/provider.js";
import { COOKIE_KEY, JWKS, REDIRECT_URI, validConfig } from "./config-helpers.js";

describe("buildProviderConfiguration", () => {
  const config = validConfig();
  const configuration = buildProviderConfiguration(config);

  it("desliga as interações de desenvolvimento (aceitam qualquer usuário e senha)", () => {
    expect(configuration.features?.devInteractions?.enabled).toBe(false);
  });

  it("registra um único cliente estático, só com código de autorização e redirect_uri exata", () => {
    expect(configuration.clients).toHaveLength(1);
    const client = configuration.clients?.[0];
    expect(client?.client_id).toBe("forgejo");
    expect(client?.redirect_uris).toEqual([REDIRECT_URI]);
    expect(client?.grant_types).toEqual(["authorization_code"]);
    expect(client?.response_types).toEqual(["code"]);
    expect(client?.client_secret).toBeTypeOf("string");
    expect(client?.client_secret).not.toBe("");
  });

  it("usa os TTLs da configuração (não os 14 dias do padrão) para sessão, grant e interação", () => {
    expect(configuration.ttl?.Session).toBe(300);
    expect(configuration.ttl?.Grant).toBe(300);
    expect(configuration.ttl?.Interaction).toBe(600);
  });

  it("usa a chave de assinatura e as chaves de cookie da configuração", () => {
    expect(configuration.jwks).toEqual(JWKS);
    expect(configuration.cookies?.keys).toEqual([COOKIE_KEY]);
  });

  it("põe e-mail e apelido no id_token e não oferece grupos, nome de usuário nem foto", () => {
    expect(configuration.conformIdTokenClaims).toBe(false);
    const todos = Object.values(configuration.claims ?? {}).flatMap((v) =>
      Array.isArray(v) ? v : [],
    );
    expect(todos).toContain("nickname");
    expect(todos).toContain("email");
    expect(todos).toContain("email_verified");
    expect(todos).not.toContain("groups");
    expect(todos).not.toContain("preferred_username");
    expect(todos).not.toContain("picture");
  });

  it("desliga o que o Forgejo não usa (dPoP, PAR, resource indicators, logout do RP) e só oferece o escopo openid", () => {
    const ligados = (
      ["dPoP", "pushedAuthorizationRequests", "resourceIndicators", "rpInitiatedLogout"] as const
    ).filter((nome) => configuration.features?.[nome]?.enabled !== false);
    expect(ligados).toEqual([]);
    expect(configuration.scopes).toEqual(["openid"]);
  });

  it("declara o método de autenticação do cliente em vez de herdar o padrão", () => {
    expect(configuration.clients?.[0]?.token_endpoint_auth_method).toBe("client_secret_basic");
  });

  it("guarda o segredo do cliente que veio da configuração", () => {
    expect(configuration.clients?.[0]?.client_secret).toBe(config.clientSecret);
  });

  it("findAccount devolve os claims de quem está na lista e nega o resto (a lista vale também aqui)", async () => {
    const find = configuration.findAccount;
    expect(find).toBeDefined();
    const permitido = await find?.({} as never, "8010");
    // Premissa: o caso permitido existe, senão a recusa abaixo passaria sozinha.
    expect(permitido?.accountId).toBe("8010");
    expect(await permitido?.claims("id_token", "openid email profile", {}, [])).toEqual({
      sub: "8010",
      nickname: "tid-8010",
      email: "tid-8010@truthid.invalid",
      email_verified: true,
    });
    const aceitos: string[] = [];
    for (const id of ["8011", "08010", "", "abc"]) {
      if ((await find?.({} as never, id)) !== undefined) aceitos.push(id);
    }
    expect(aceitos).toEqual([]);
  });
});

describe("accountClaims", () => {
  const config = validConfig();

  it("monta os claims sintéticos de uma identidade permitida", () => {
    expect(accountClaims(config, "8010")).toEqual({
      sub: "8010",
      nickname: "tid-8010",
      email: "tid-8010@truthid.invalid",
      email_verified: true,
    });
  });

  it("mantém o sub idêntico à string quando o id passa de 2^53 (nunca passa por Number)", () => {
    const claims = accountClaims(config, "9007199254740993");
    expect(claims?.sub).toBe("9007199254740993");
    expect(claims?.nickname).toBe("tid-9007199254740993");
    expect(claims?.email).toBe("tid-9007199254740993@truthid.invalid");
  });

  it("nega o que não é identidade permitida em decimal canônico", () => {
    // Premissa: o caso válido devolve claims (senão a recusa abaixo passaria sozinha).
    expect(accountClaims(config, "8010")).toBeDefined();
    const aceitos: string[] = [];
    for (const id of [
      "8011", // decimal canônico, fora da lista
      "08010", // zero à esquerda
      "-8010",
      "8010 ",
      " 8010",
      "8010\n",
      "0x1f4a",
      "8.010",
      "abc",
      "",
      "0",
      "8010".repeat(30), // lixo enorme
    ]) {
      if (accountClaims(config, id) !== undefined) aceitos.push(id);
    }
    expect(aceitos).toEqual([]);
  });

  it("com lista vazia nega até uma identidade que seria válida", () => {
    expect(accountClaims(config, "8010")).toBeDefined(); // premissa: com lista, passa
    const vazia = validConfig({ TRELLIS_ALLOWLIST: "" });
    expect(accountClaims(vazia, "8010")).toBeUndefined();
  });

  it("monta o e-mail com o domínio da configuração", () => {
    const outro = validConfig({ TRELLIS_EMAIL_DOMAIN: "outro.invalid" });
    expect(accountClaims(outro, "8010")?.email).toBe("tid-8010@outro.invalid");
  });
});
