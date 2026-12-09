import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Jar,
  aprovar,
  autorizar,
  fecharPontes,
  nonceDe,
  pedir,
  subirPonte,
} from "./bridge-helpers.js";

afterEach(fecharPontes);

describe("createBridge: servidor e roteamento", () => {
  it("aplica os limites HTTP do config (cabeçalhos, requisição, conexões)", async () => {
    const p = await subirPonte({
      env: {
        TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "7000",
        TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "21000",
        TRELLIS_HTTP_MAX_CONNECTIONS: "77",
      },
    });
    expect({
      cabecalhos: p.server.headersTimeout,
      requisicao: p.server.requestTimeout,
      conexoes: p.server.maxConnections,
    }).toEqual({ cabecalhos: 7_000, requisicao: 21_000, conexoes: 77 });
  });

  it("POST /phone com o desafio da tela aprova a interação (200, {ok:true}); sem desafio, 400 uniforme", async () => {
    const p = await subirPonte();
    const jar = new Jar();
    const { uid } = await autorizar(p.base, jar);
    const nonce = nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
    expect(nonce).not.toBe(""); // premissa
    expect(p.board.has(uid)).toBe(false);
    expect(await aprovar(p.base, nonce)).toBe(200);
    expect(p.board.has(uid)).toBe(true);
    expect(await aprovar(p.base, nonce)).toBe(400); // o nonce é de uso único
  });

  it("GET e outros métodos em /phone dão 405 e não tocam o store", async () => {
    const p = await subirPonte();
    const achados: string[] = [];
    for (const metodo of ["GET", "PUT", "DELETE", "PATCH"]) {
      const r = await fetch(`${p.base}/phone`, { method: metodo });
      await r.text();
      if (r.status !== 405) achados.push(`${metodo} ${r.status}`);
    }
    expect(achados).toEqual([]);
  });

  it("o resto vai para o provedor: discovery responde, /phone/extra e /interaction (sem uid) dão 404", async () => {
    const p = await subirPonte();
    expect((await fetch(`${p.base}/.well-known/openid-configuration`)).status).toBe(200);
    const achados: string[] = [];
    for (const caminho of ["/phone/extra", "/interaction", "/interaction/x/finish/extra"]) {
      const r = await fetch(`${p.base}${caminho}`);
      await r.text();
      if (r.status !== 404) achados.push(`${caminho} ${r.status}`);
    }
    expect(achados).toEqual([]);
  });

  it("o limite de taxa do celular vale: acima de TRELLIS_PHONE_RATE_MAX na janela, 429", async () => {
    const p = await subirPonte({
      env: { TRELLIS_PHONE_RATE_MAX: "2", TRELLIS_PHONE_RATE_WINDOW_MS: "60000" },
    });
    const status: number[] = [];
    for (let i = 0; i < 3; i += 1) status.push(await aprovar(p.base, "nonce-inexistente"));
    expect(status).toEqual([400, 400, 429]);
    // A janela é medida no relógio injetado: ao passar, volta a responder.
    p.clock.advance(60_000);
    expect(await aprovar(p.base, "nonce-inexistente")).toBe(400);
  });
});

describe("createBridge: relógio", () => {
  it("sem relógio injetado usa o monotônico (performance.now) para os TTLs do store", async () => {
    // Só o relógio monotônico anda: o de parede (Date.now) segue o real, e o TTL do desafio
    // é decidido por `performance.now`. Com `Date.now` no lugar, o desafio nunca expiraria.
    let t = 1_000;
    const espiao = vi.spyOn(performance, "now").mockImplementation(() => t);
    try {
      const p = await subirPonte({ semRelogio: true });
      const jar = new Jar();
      const { uid } = await autorizar(p.base, jar);
      const ler = async () => nonceDe(await (await pedir(jar, `${p.base}/interaction/${uid}`)).text());
      const a = await ler();
      expect(a).not.toBe(""); // premissa: a tela emitiu
      t += 30_000; // TTL do desafio no validEnv: no instante exato ainda vale
      expect(await ler()).toBe(a);
      t += 1;
      const b = await ler();
      expect(b).not.toBe("");
      expect(b).not.toBe(a);
    } finally {
      espiao.mockRestore();
    }
  });
});
