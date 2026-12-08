import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createPhoneHandler } from "../src/phone-endpoint.js";
import { RateLimiter } from "../src/rate-limit.js";
import { NONCE_A, NONCE_B, challenge, validBody, world, type WorldOptions } from "./helpers.js";

const MAX_BODY = 2_048;
const abertos: Server[] = [];
afterEach(async () => {
  while (abertos.length > 0) {
    const server = abertos.pop();
    await new Promise<void>((ok) => {
      server?.closeAllConnections();
      server?.close(() => ok());
    });
  }
});

interface Opcoes extends WorldOptions {
  rate?: { max: number; windowMs: number };
  readTimeoutMs?: number;
}

async function subir(options: Opcoes = {}) {
  const w = world(options);
  const rate = options.rate ?? { max: 1_000, windowMs: 60_000 };
  const limiter = new RateLimiter({ now: () => w.clock.now(), ...rate });
  const handler = createPhoneHandler({
    phone: w.deps,
    limiter,
    maxBodyBytes: MAX_BODY,
    readTimeoutMs: options.readTimeoutMs ?? 5_000,
  });
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  abertos.push(server);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/phone`;
  return { w, url, limiter };
}

interface Resposta {
  status: number;
  corpo: string;
  cabecalhos: Headers;
}

async function pedir(
  url: string,
  init: { method?: string; body?: string; contentType?: string | null; headers?: Record<string, string> } = {},
): Promise<Resposta> {
  const headers: Record<string, string> = { ...init.headers };
  if (init.contentType !== null) headers["content-type"] = init.contentType ?? "application/json";
  const r = await fetch(url, { method: init.method ?? "POST", body: init.body, headers });
  return { status: r.status, corpo: await r.text(), cabecalhos: r.headers };
}

const post = (url: string, body: unknown) => pedir(url, { body: JSON.stringify(body) });

describe("handlePhoneRequest: caminho feliz", () => {
  it("POST JSON válido: 200 {ok:true}, a interação fica aprovada com a identidade 7", async () => {
    const { w, url } = await subir();
    const r = await post(url, validBody(NONCE_A));
    expect({ status: r.status, corpo: r.corpo }).toEqual({ status: 200, corpo: '{"ok":true}' });
    expect(w.board.consume("uid-A")).toBe(7n);
  });

  it("aceita `application/json; charset=utf-8`", async () => {
    const { w, url } = await subir();
    const r = await pedir(url, {
      body: JSON.stringify(validBody(NONCE_A)),
      contentType: "application/json; charset=utf-8",
    });
    expect(r.status).toBe(200);
    expect(w.board.consume("uid-A")).toBe(7n);
  });

  it("a resposta não tem CORS nem cookie e não é cacheável", async () => {
    const { url } = await subir();
    const r = await post(url, validBody(NONCE_A));
    expect(r.status).toBe(200); // premissa
    const nomes = [...r.cabecalhos.keys()].filter((n) => n.startsWith("access-control-") || n === "set-cookie");
    expect({ nomes, cache: r.cabecalhos.get("cache-control") }).toEqual({ nomes: [], cache: "no-store" });
  });

  it("ignora cookies: a aprovação é do uid do desafio, não do cookie", async () => {
    const { w, url } = await subir();
    w.store.issue("uid-B", challenge(NONCE_B, w.clock.now()));
    const r = await pedir(url, {
      body: JSON.stringify(validBody(NONCE_A)),
      headers: { cookie: "_interaction=uid-B" },
    });
    expect(r.status).toBe(200); // premissa
    expect({ a: w.board.consume("uid-A"), b: w.board.consume("uid-B") }).toEqual({ a: 7n, b: undefined });
  });
});

describe("handlePhoneRequest: recusas com resposta uniforme", () => {
  it("todas as recusas de validação têm o mesmo status e o mesmo corpo", async () => {
    const ok = await subir();
    expect((await post(ok.url, validBody(NONCE_A))).status).toBe(200); // controle

    const cenarios: Array<[string, Opcoes, unknown]> = [
      ["nonce desconhecido", {}, validBody(NONCE_B)],
      ["assinatura fora do formato", {}, { ...validBody(NONCE_A), signature: "xyz" }],
      ["approved falso", {}, { ...validBody(NONCE_A), approved: false }],
      ["verificador nega", { verify: async () => ({ valid: false }) }, validBody(NONCE_A)],
      ["verificador lança", { verify: async () => { throw new Error("rpc"); } }, validBody(NONCE_A)],
      ["identidade fora da lista", { allow: ["8"] }, validBody(NONCE_A)],
      ["corpo não é objeto", {}, [1, 2]],
    ];
    const vistos: string[] = [];
    for (const [nome, opts, corpo] of cenarios) {
      const { w, url } = await subir(opts);
      const r = await post(url, corpo);
      vistos.push(`${nome}: ${r.status} ${r.corpo}`);
      expect(w.board.consume("uid-A"), nome).toBeUndefined();
    }
    expect(vistos).toEqual(cenarios.map(([nome]) => `${nome}: 400 {"ok":false}`));
  });

  it("Content-Type que não é JSON: 400 sem gastar o nonce nem chamar o verificador", async () => {
    const { w, url } = await subir();
    const corpo = JSON.stringify(validBody(NONCE_A));
    const falhas: string[] = [];
    for (const contentType of ["text/plain", "application/jsonx", "multipart/form-data", "application/x-www-form-urlencoded", null]) {
      const r = await pedir(url, { body: corpo, contentType });
      if (r.status !== 400 || r.corpo !== '{"ok":false}') falhas.push(`${String(contentType)} -> ${r.status}`);
    }
    expect(falhas).toEqual([]);
    expect(w.calls).toHaveLength(0);
    expect((await post(url, validBody(NONCE_A))).status).toBe(200); // o nonce continua válido
  });

  it("JSON malformado: 400, nonce intacto", async () => {
    const { w, url } = await subir();
    const r = await pedir(url, { body: '{"approved": tru' });
    expect({ status: r.status, corpo: r.corpo }).toEqual({ status: 400, corpo: '{"ok":false}' });
    expect(w.calls).toHaveLength(0);
    expect((await post(url, validBody(NONCE_A))).status).toBe(200);
  });

  it("corpo acima do teto: 400 sem chamar o verificador; no teto exato, passa", async () => {
    const { w, url } = await subir();
    const base = JSON.stringify(validBody(NONCE_A));
    const noTeto = base + " ".repeat(MAX_BODY - Buffer.byteLength(base));
    const acima = noTeto + " ";
    const grande = await pedir(url, { body: acima });
    expect({ status: grande.status, corpo: grande.corpo }).toEqual({ status: 400, corpo: '{"ok":false}' });
    expect(w.calls).toHaveLength(0);
    const exato = await pedir(url, { body: noTeto });
    expect(exato.status).toBe(200);
  });

  it("corpo enorme (10x o teto) também é recusado sem chamar o verificador", async () => {
    const { w, url } = await subir();
    const r = await pedir(url, { body: JSON.stringify({ ...validBody(NONCE_A), lixo: "x".repeat(MAX_BODY * 10) }) });
    expect(r.status).toBe(400);
    expect(w.calls).toHaveLength(0);
  });

  it("outros métodos: 405 sem CORS, nada é aprovado", async () => {
    const { w, url } = await subir();
    const vistos: string[] = [];
    for (const method of ["GET", "PUT", "DELETE", "OPTIONS", "PATCH"]) {
      const r = await pedir(url, { method, body: method === "GET" ? undefined : JSON.stringify(validBody(NONCE_A)) });
      const cors = [...r.cabecalhos.keys()].some((n) => n.startsWith("access-control-"));
      vistos.push(`${method}: ${r.status} cors=${cors}`);
    }
    expect(vistos).toEqual(["GET", "PUT", "DELETE", "OPTIONS", "PATCH"].map((m) => `${m}: 405 cors=false`));
    expect(w.calls).toHaveLength(0);
  });
});

describe("handlePhoneRequest: limite de taxa (global, janela fixa)", () => {
  it("além do limite: 429 {ok:false} sem tocar no verificador nem gastar o nonce; a janela nova libera", async () => {
    // Janela de 20 s, menor que o TTL do desafio (30 s): o relógio é um só, e
    // avançar além do TTL expiraria o nonce e esconderia o que o teste prova.
    const { w, url } = await subir({ rate: { max: 3, windowMs: 20_000 } });
    // 3 requisições inválidas gastam a cota (o limite conta toda requisição).
    for (let i = 0; i < 3; i++) expect((await post(url, { approved: false })).status).toBe(400);
    const limitada = await post(url, validBody(NONCE_A));
    expect({ status: limitada.status, corpo: limitada.corpo }).toEqual({ status: 429, corpo: '{"ok":false}' });
    expect(w.calls).toHaveLength(0);
    w.clock.advance(20_000);
    const liberada = await post(url, validBody(NONCE_A)); // o nonce não foi gasto pelo 429
    expect(liberada.status).toBe(200);
    expect(w.board.consume("uid-A")).toBe(7n);
  });

  it("a cota conta também Content-Type errado e método errado", async () => {
    const { url } = await subir({ rate: { max: 2, windowMs: 60_000 } });
    expect((await pedir(url, { body: "x", contentType: "text/plain" })).status).toBe(400);
    expect((await pedir(url, { method: "GET" })).status).toBe(405);
    expect((await post(url, validBody(NONCE_A))).status).toBe(429);
  });
});
