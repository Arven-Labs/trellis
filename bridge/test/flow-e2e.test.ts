import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ID_A,
  ID_B,
  Jar,
  autorizar,
  fecharPontes,
  finalizar,
  payloadDoIdToken,
  retomar,
  seguirAteCode,
  subirPonte,
  trocarPorToken,
  verTelaEAprovar,
} from "./bridge-helpers.js";
import { approves } from "./helpers.js";

afterEach(fecharPontes);

describe("fluxo ponta a ponta: /auth → QR → celular → finish → code → /token", () => {
  it("termina no redirect_uri com o code (sem 2ª interação de consent) e o id_token traz sub, email e nickname", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid, status } = await autorizar(p.base, jar, { state: "meu-estado" });
    expect(status).toBe(303); // premissa: o authorize abriu a interação de login
    await verTelaEAprovar(p.base, jar, uid);
    const fim = await finalizar(p.base, jar, uid);
    expect(fim.status).toBe(303);
    const resume = fim.headers.get("location") ?? "";
    expect(resume).toContain(`/auth/${uid}`);
    // MEDIDO AQUI (Etapa 0, itens 1 e 2), só no servidor: o POST com o cookie `_interaction`
    // é aceito (o jar reenvia todo cookie; o que um navegador envia sob SameSite=lax NÃO foi
    // medido) e o Grant dispensa o consent: a retomada vai direto ao cliente, com o state.
    const r = await retomar(p.base, jar, resume);
    expect(r.location).toContain("state=meu-estado");
    expect(r.location).not.toContain("/interaction/");
    expect(r.code).toMatch(/^[\w-]{10,}$/);
    const token = await trocarPorToken(p.base, r.code ?? "");
    expect(token.status).toBe(200);
    expect(String(token.body["scope"]).split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(token.body["refresh_token"]).toBeUndefined();
    const claims = payloadDoIdToken(token.body["id_token"]);
    expect({ sub: claims["sub"], email: claims["email"], nickname: claims["nickname"] }).toEqual({
      sub: "8010",
      email: "tid-8010@truthid.invalid",
      nickname: "tid-8010",
    });
    expect(claims["iss"]).toBe(p.base);
    expect(claims["aud"]).toBe("forgejo");
  });

  it("escopo pedido fora de openid, email e profile não chega ao Grant nem ao token", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar, { scope: "openid email offline_access foo" });
    await verTelaEAprovar(p.base, jar, uid);
    // O provedor também filtra o escopo do token por conta própria: a prova do filtro
    // DA PONTE é o que ela grava no Grant.
    const espiao = vi.spyOn(p.provider.Grant.prototype, "addOIDCScope");
    const fim = await finalizar(p.base, jar, uid);
    expect(espiao.mock.calls).toEqual([["openid email"]]);
    espiao.mockRestore();
    const r = await retomar(p.base, jar, fim.headers.get("location") ?? "");
    expect(r.code).toBeDefined();
    const token = await trocarPorToken(p.base, r.code ?? "");
    expect(String(token.body["scope"]).split(" ").sort()).toEqual(["email", "openid"]);
    expect(token.body["refresh_token"]).toBeUndefined();
  });

  it("a 2ª autorização com a sessão viva volta a pedir o QR (policy always_qr por HTTP)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const um = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, um.uid);
    const fim = await finalizar(p.base, jar, um.uid);
    const r = await retomar(p.base, jar, fim.headers.get("location") ?? "");
    expect(r.code).toBeDefined(); // premissa: o 1º login terminou e a sessão existe
    expect(jar.tem("_session")).toBe(true);
    const dois = await autorizar(p.base, jar);
    expect(dois.status).toBe(303);
    expect(dois.uid).not.toBe("");
    expect(dois.uid).not.toBe(um.uid);
    expect(dois.location).toContain("/interaction/");
  });

  it("o code só vale uma vez", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, uid);
    const fim = await finalizar(p.base, jar, uid);
    const r = await retomar(p.base, jar, fim.headers.get("location") ?? "");
    expect((await trocarPorToken(p.base, r.code ?? "")).status).toBe(200);
    expect((await trocarPorToken(p.base, r.code ?? "")).status).toBe(400);
  });

  it("MEDIÇÃO (Etapa 0, item 4): outra identidade da lista, com a sessão da primeira viva, também termina com code e o sub dela", async () => {
    let atual = ID_A;
    const p = await subirPonte({ verify: async (c) => approves(atual)(c) });
    const jar = new Jar();
    const um = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, um.uid);
    const fimUm = await finalizar(p.base, jar, um.uid);
    expect((await retomar(p.base, jar, fimUm.headers.get("location") ?? "")).code).toBeDefined();

    atual = ID_B;
    const dois = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, dois.uid);
    const fimDois = await finalizar(p.base, jar, dois.uid);
    expect(fimDois.status).toBe(303);
    // Com a sessão de outra conta viva, o provedor devolve um formulário auto-enviado
    // para `/session/end/confirm` (logout da sessão anterior): `seguirAteCode` faz o que o
    // navegador faria. A `trilha` entra no registro da medição.
    const r = await seguirAteCode(p.base, jar, fimDois.headers.get("location") ?? "");
    expect(r.trilha.join("\n")).toContain("/session/end/confirm");
    expect({ code: r.code !== undefined, trilha: r.trilha }).toEqual({ code: true, trilha: r.trilha });
    const claims = payloadDoIdToken((await trocarPorToken(p.base, r.code ?? "")).body["id_token"]);
    expect(claims["sub"]).toBe(ID_B.toString());
  });
});
