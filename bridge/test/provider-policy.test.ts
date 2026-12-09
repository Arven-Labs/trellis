import { describe, expect, it } from "vitest";
import { buildProviderConfiguration } from "../src/provider.js";
import { validConfig } from "./config-helpers.js";

// A política de interação é a do `oidc-provider` mais um `Check` nosso no prompt de
// `login`. Aqui só exercitamos o `Check` (função pura sobre `ctx.oidc`); o fluxo HTTP
// com sessão real só existe depois da 2b-2b (precisa do `finish`).
function loginChecks() {
  const policy = buildProviderConfiguration(validConfig()).interactions?.policy;
  return { policy, login: policy?.find((p) => p.name === "login") };
}

const ctx = (oidc: Record<string, unknown>) => ({ oidc }) as never;

describe("interactions.policy: o login sempre pede o QR", () => {
  it("o prompt de login tem a checagem `always_qr`", () => {
    const { login } = loginChecks();
    expect(login?.checks.find((c) => c.reason === "always_qr")).toBeDefined();
  });

  it("com sessão válida e sem login feito NESTA interação, pede o login", async () => {
    const { login } = loginChecks();
    const check = login?.checks.find((c) => c.reason === "always_qr");
    expect(check).toBeDefined(); // premissa
    const resultado = await check?.check(ctx({ session: { accountId: "8010" }, result: undefined }));
    expect(resultado).toBe(true);
  });

  it("depois de `result.login` (a interação terminou), não pede de novo", async () => {
    const { login } = loginChecks();
    const check = login?.checks.find((c) => c.reason === "always_qr");
    expect(check).toBeDefined(); // premissa
    const resultado = await check?.check(
      ctx({ session: { accountId: "8010" }, result: { login: { accountId: "8010" } } }),
    );
    expect(resultado).toBe(false);
  });

  it("um `result` sem `login` (só consent) não vale como login feito", async () => {
    const { login } = loginChecks();
    const check = login?.checks.find((c) => c.reason === "always_qr");
    expect(check).toBeDefined(); // premissa
    const resultado = await check?.check(
      ctx({ session: { accountId: "8010" }, result: { consent: { grantId: "g" } } }),
    );
    expect(resultado).toBe(true);
  });

  it("`result.login` vazio (null, false, 0, \"\") não vale como login feito: o resume também o ignora", async () => {
    const { login } = loginChecks();
    const check = login?.checks.find((c) => c.reason === "always_qr");
    expect(check).toBeDefined(); // premissa
    const aceitos: string[] = [];
    for (const vazio of [null, false, 0, ""]) {
      const resultado = await check?.check(
        ctx({ session: { accountId: "8010" }, result: { login: vazio } }),
      );
      if (resultado !== true) aceitos.push(JSON.stringify(vazio));
    }
    expect(aceitos).toEqual([]);
  });

  it("as checagens e prompts padrão continuam (nada foi apagado)", () => {
    const { policy, login } = loginChecks();
    expect(policy?.map((p) => p.name)).toEqual(["login", "consent"]);
    const razoes = (login?.checks ?? []).map((c) => c.reason);
    expect(razoes).toEqual(expect.arrayContaining(["no_session", "max_age", "id_token_hint"]));
  });
});
