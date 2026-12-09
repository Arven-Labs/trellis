import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DENIED_BODY,
  DENIED_STATUS,
  Jar,
  aprovar,
  autorizar,
  fecharPontes,
  finalizar,
  nonceDe,
  pedir,
  retomar,
  subirPonte,
  verTelaEAprovar,
} from "./bridge-helpers.js";
import { TTL } from "./helpers.js";

afterEach(fecharPontes);

// Recusa uniforme. Na recusa do `finish`, o corpo traz também um link de volta ao login
// (`/interaction/<uid da URL>`): a pessoa que demorou ou clicou duas vezes tem saída.
async function recusa(res: Response, voltaPara?: string): Promise<string> {
  const corpo = await res.text();
  const problemas: string[] = [];
  if (res.status !== DENIED_STATUS) problemas.push(`status ${res.status}`);
  if (voltaPara === undefined) {
    if (corpo.trim() !== DENIED_BODY) problemas.push(`corpo ${corpo.slice(0, 80)}`);
  } else {
    if (!corpo.includes(DENIED_BODY)) problemas.push(`sem o texto: ${corpo.slice(0, 80)}`);
    if (!corpo.includes(`<a href="/interaction/${voltaPara}">Voltar ao login</a>`)) {
      problemas.push("sem o link de volta");
    }
    if (res.headers.get("content-type")?.startsWith("text/html") !== true) problemas.push("não é html");
  }
  if (res.headers.get("location") !== null) problemas.push("tem Location");
  return problemas.join("; ");
}

describe("GET /interaction/<uid>: a tela do QR", () => {
  it("com o cookie da interação mostra o QR (desafio do uid), sem cache e com CSP sem script", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    expect(uid).not.toBe(""); // premissa: a autorização abriu a interação
    const res = await pedir(jar, `${p.base}/interaction/${uid}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    // Sem `form-action`: o Chrome o aplica ao redirect do finish para o cliente (outro site).
    expect(csp).not.toContain("form-action");
    expect(csp).not.toContain("script-src");
    expect(csp).toContain("base-uri 'none'");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(html).toMatch(/<meta http-equiv="refresh" content="3"/);
    expect(html).not.toMatch(/<script/i);
    expect(nonceDe(html)).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.emitidos).toEqual([uid]);
  });

  it("a recarga mostra o MESMO desafio (peek), sem emitir outro", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const a = nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
    const b = nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
    expect(a).not.toBe("");
    expect(b).toBe(a);
    expect(p.emitidos).toEqual([uid]);
  });

  it("depois do TTL do desafio a recarga emite um desafio NOVO; no instante exato ainda é o mesmo", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const a = nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
    p.clock.advance(TTL);
    expect(nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text())).toBe(a);
    p.clock.advance(1);
    const c = nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
    expect(c).not.toBe("");
    expect(c).not.toBe(a);
    expect(p.emitidos).toEqual([uid, uid]);
  });

  it("sem o cookie da interação nega de forma uniforme e não emite desafio", async () => {
    const p = await subirPonte();
    const dono = new Jar();
    const { uid } = await autorizar(p.base, dono);
    const sem = await pedir(new Jar(), `${p.base}/interaction/${uid}`);
    expect(await recusa(sem)).toBe("");
    expect(p.emitidos).toEqual([]);
  });

  it("cookie da interação A com o uid de B na URL nega, e não emite nem revela o desafio de B", async () => {
    const p = await subirPonte();
    const a = new Jar();
    const b = new Jar();
    const ia = await autorizar(p.base, a);
    const ib = await autorizar(p.base, b);
    expect(ia.uid).not.toBe(ib.uid); // premissa
    const noB = nonceDe(await (await pedir(b, `${p.base}/interaction/${ib.uid}`)).text());
    expect(noB).not.toBe(""); // premissa: B tem desafio
    const emitidosAntes = p.emitidos.length;
    const res = await pedir(a, `${p.base}/interaction/${ib.uid}`);
    const corpo = await res.text();
    expect(res.status).toBe(DENIED_STATUS);
    expect(corpo).not.toContain(noB);
    expect(p.emitidos.length).toBe(emitidosAntes);
  });

  it("depois que o celular aprova, a tela troca o QR pelo botão Continuar (POST para o finish do mesmo uid)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const nonce = await verTelaEAprovar(p.base, jar, uid);
    const res = await pedir(jar, `${p.base}/interaction/${uid}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain(`<form method="post" action="/interaction/${uid}/finish">`);
    expect(html).toContain('<button type="submit">Continuar</button>');
    expect(html).not.toContain(nonce);
    expect(html).not.toMatch(/<meta http-equiv="refresh"/);
    expect(p.board.has(uid)).toBe(true); // a leitura não gastou a aprovação
  });

  it("aprovação expirada: a tela volta ao QR (desafio novo)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const nonce = await verTelaEAprovar(p.base, jar, uid);
    p.clock.advance(TTL + 1);
    const html = await (await pedir(jar, `${p.base}/interaction/${uid}`)).text();
    expect(html).not.toContain("<form");
    const novo = nonceDe(html);
    expect(novo).not.toBe("");
    expect(novo).not.toBe(nonce);
  });

  it("outros métodos em /interaction/<uid> dão 405 com Allow: GET, e uid fora do formato cai no provedor (404)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const achados: string[] = [];
    for (const metodo of ["POST", "PUT", "DELETE", "PATCH"]) {
      const r = await pedir(jar, `${p.base}/interaction/${uid}`, { method: metodo });
      await r.text();
      if (r.status !== 405 || r.headers.get("allow") !== "GET") achados.push(`${metodo} ${r.status}`);
    }
    for (const caminho of ["/interaction/a%2Fb", "/interaction/", `/interaction/${"x".repeat(200)}`]) {
      const r = await pedir(jar, `${p.base}${caminho}`);
      await r.text();
      if (r.status !== 404) achados.push(`${caminho.slice(0, 30)} ${r.status}`);
    }
    expect(achados).toEqual([]);
  });
});

describe("POST /interaction/<uid>/finish: consumir a aprovação e terminar o login", () => {
  it("sem aprovação nega de forma uniforme (sem Location)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
  });

  it("sem o cookie da interação nega, e NÃO consome a aprovação do dono", async () => {
    const p = await subirPonte();
    const dono = new Jar();
    const { uid } = await autorizar(p.base, dono);
    await verTelaEAprovar(p.base, dono, uid);
    expect(p.board.has(uid)).toBe(true); // premissa
    expect(await recusa(await finalizar(p.base, new Jar(), uid), uid)).toBe("");
    expect(p.board.has(uid)).toBe(true);
  });

  it("cookie de A com o uid de B na URL nega, e NÃO consome a aprovação de B (que ainda termina o login de B)", async () => {
    const p = await subirPonte();
    const a = new Jar();
    const b = new Jar();
    const ia = await autorizar(p.base, a);
    const ib = await autorizar(p.base, b);
    await verTelaEAprovar(p.base, b, ib.uid);
    await verTelaEAprovar(p.base, a, ia.uid);
    expect(p.board.has(ib.uid)).toBe(true); // premissa
    expect(await recusa(await finalizar(p.base, a, ib.uid), ib.uid)).toBe("");
    expect(p.board.has(ib.uid)).toBe(true);
    expect(p.board.has(ia.uid)).toBe(true);
    const ok = await finalizar(p.base, b, ib.uid);
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe(`${p.base}/auth/${ib.uid}`);
  });

  it("a aprovação é de uso único: o 2º finish nega", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, uid);
    const primeiro = await finalizar(p.base, jar, uid);
    expect(primeiro.status).toBe(303); // premissa: o 1º terminou
    // Duplo clique: o 2º POST encontra a aprovação gasta; a pessoa recebe o link de volta.
    expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
  });

  it("aprovação expirada (1 ms depois do TTL) nega; no instante exato ainda vale", async () => {
    const exato = await subirPonte();
    const j1 = new Jar();
    const u1 = (await autorizar(exato.base, j1)).uid;
    await verTelaEAprovar(exato.base, j1, u1);
    exato.clock.advance(TTL);
    expect((await finalizar(exato.base, j1, u1)).status).toBe(303);

    const depois = await subirPonte();
    const j2 = new Jar();
    const u2 = (await autorizar(depois.base, j2)).uid;
    await verTelaEAprovar(depois.base, j2, u2);
    depois.clock.advance(TTL + 1);
    expect(await recusa(await finalizar(depois.base, j2, u2), u2)).toBe("");
  });

  it("identidade aprovada que saiu da lista de permitidos nega, gasta a aprovação e não vai ao cliente", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    p.board.approve(uid, 424242n); // fora da allowlist (8010 e 9007199254740993)
    expect(p.board.has(uid)).toBe(true); // premissa
    const espiao = vi.spyOn(p.provider.Grant.prototype, "save");
    try {
      expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
      expect(espiao).not.toHaveBeenCalled(); // a allowlist vem ANTES do Grant
    } finally {
      espiao.mockRestore();
    }
    expect(p.board.has(uid)).toBe(false);
  });

  it("GET e outros métodos no finish dão 405 e não consomem a aprovação", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, uid);
    const achados: string[] = [];
    for (const metodo of ["GET", "PUT", "DELETE", "PATCH"]) {
      const r = await pedir(jar, `${p.base}/interaction/${uid}/finish`, { method: metodo });
      await r.text();
      if (r.status !== 405 || r.headers.get("allow") !== "POST") achados.push(`${metodo} ${r.status}`);
    }
    expect(achados).toEqual([]);
    expect(p.board.has(uid)).toBe(true);
  });

  it("falha ao salvar o Grant nega de forma uniforme e a aprovação já foi gasta", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, uid);
    const espiao = vi
      .spyOn(p.provider.Grant.prototype, "save")
      .mockRejectedValue(new Error("falha simulada do adapter"));
    try {
      expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
      expect(espiao).toHaveBeenCalledTimes(1); // premissa: o caminho do Grant foi exercido
    } finally {
      espiao.mockRestore();
    }
    expect(p.board.has(uid)).toBe(false);
  });

  it("as rotas de desenvolvimento do provedor continuam 404 (login e confirm)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const achados: string[] = [];
    for (const sufixo of ["login", "confirm", "abort"]) {
      for (const metodo of ["GET", "POST"]) {
        const r = await pedir(jar, `${p.base}/interaction/${uid}/${sufixo}`, { method: metodo });
        await r.text();
        if (r.status !== 404) achados.push(`${metodo} ${sufixo} ${r.status}`);
      }
    }
    expect(achados).toEqual([]);
    expect(await aprovar(p.base, "nonce-inexistente")).toBe(400); // /phone é nosso: uniforme, sem 404
  });
});

describe("o link de volta da recusa do finish: o que a pessoa encontra ao clicar", () => {
  it("aprovação expirada: o link leva à tela do QR, com desafio novo (a saída funciona)", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const nonce = await verTelaEAprovar(p.base, jar, uid);
    p.clock.advance(TTL + 1);
    const recusado = await finalizar(p.base, jar, uid);
    expect(await recusa(recusado, uid)).toBe("");
    const tela = await pedir(jar, `${p.base}/interaction/${uid}`); // o que o link abre
    const html = await tela.text();
    expect(tela.status).toBe(200);
    expect(html).not.toContain("<form");
    expect(nonceDe(html)).not.toBe("");
    expect(nonceDe(html)).not.toBe(nonce);
  });

  it("LIMITE: depois da retomada (login já concluído), o 2º POST traz o link, mas o link leva à recusa em texto puro", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    await verTelaEAprovar(p.base, jar, uid);
    const fim = await finalizar(p.base, jar, uid);
    const r = await retomar(p.base, jar, fim.headers.get("location") ?? "");
    expect(r.code).toBeDefined(); // premissa: o 1º login terminou e o provedor destruiu a interação
    expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
    // O link não tem para onde levar: a interação não existe mais. O texto do PR e do ADR 0006
    // diz isso; quem chega aqui reinicia o login pelo botão do Forgejo.
    expect(await recusa(await pedir(jar, `${p.base}/interaction/${uid}`))).toBe("");
  });
});

describe("reforços da revisão da 2b-2b", () => {
  it("nonce repetido entre dois uids: o store recusa e a tela nega (não mostra o desafio duplicado)", async () => {
    const fixo = "33333333-3333-4333-8333-333333333333";
    const p = await subirPonte({
      desafio: (_uid, base) => ({ type: "challenge", nonce: fixo, issuedAt: Date.now(), origin: base }),
    });
    const a = new Jar();
    const b = new Jar();
    const ia = await autorizar(p.base, a);
    const ib = await autorizar(p.base, b);
    const primeira = await pedir(a, `${p.base}/interaction/${ia.uid}`);
    expect(nonceDe(await primeira.text())).toBe(fixo); // premissa: o 1º emitiu
    expect(await recusa(await pedir(b, `${p.base}/interaction/${ib.uid}`))).toBe("");
    expect(p.emitidos).toEqual([ia.uid, ib.uid]);
  });

  it("uid de 128 caracteres chega à nossa rota (400 sem cookie); 129 cai no provedor (404)", async () => {
    const p = await subirPonte();
    const r128 = await fetch(`${p.base}/interaction/${"a".repeat(128)}`);
    await r128.text();
    const r129 = await fetch(`${p.base}/interaction/${"a".repeat(129)}`);
    await r129.text();
    expect([r128.status, r129.status]).toEqual([DENIED_STATUS, 404]);
  });

  it("pedido sem openid chega ao finish e nega (400), com a aprovação gasta e sem Grant", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid, status } = await autorizar(p.base, jar, { scope: "email" });
    expect(status).toBe(303); // premissa: o provedor abriu a interação mesmo sem openid
    await verTelaEAprovar(p.base, jar, uid);
    const espiao = vi.spyOn(p.provider.Grant.prototype, "save");
    try {
      expect(await recusa(await finalizar(p.base, jar, uid), uid)).toBe("");
      expect(espiao).not.toHaveBeenCalled();
    } finally {
      espiao.mockRestore();
    }
    expect(p.board.has(uid)).toBe(false);
  });
});
