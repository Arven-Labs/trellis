import { createServer } from "node:http";
import type { Server } from "node:http";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_TTL_MS } from "../src/limits.js";
import { createPhoneHandler } from "../src/phone-endpoint.js";
import type { PhoneHandlerOptions } from "../src/phone-endpoint.js";
import { handlePhonePost } from "../src/phone-post.js";
import { RateLimiter } from "../src/rate-limit.js";
import { NONCE_A, validBody, world } from "./helpers.js";

const MAX_BODY = 2_048;
const TETO_CORPO = 65_536;
const abertos: Server[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (abertos.length > 0) {
    const server = abertos.pop();
    await new Promise<void>((ok) => {
      server?.closeAllConnections();
      server?.close(() => ok());
    });
  }
});

function montar(over: Partial<PhoneHandlerOptions> = {}, rate = { max: 1_000, windowMs: 20_000 }) {
  const w = world();
  const limiter = new RateLimiter({ now: () => w.clock.now(), ...rate });
  const options: PhoneHandlerOptions = {
    phone: w.deps,
    limiter,
    maxBodyBytes: MAX_BODY,
    readTimeoutMs: 5_000,
    ...over,
  };
  return { w, options };
}

async function subir(options: PhoneHandlerOptions) {
  const handler = createPhoneHandler(options);
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  abertos.push(server);
  const { port } = server.address() as AddressInfo;
  return { port, url: `http://127.0.0.1:${port}/phone` };
}

const dorme = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

describe("createPhoneHandler: limites validados na construção (I-1)", () => {
  it("recusa maxBodyBytes e readTimeoutMs que desligariam o limite; aceita o teto exato", () => {
    const aceitos: string[] = [];
    for (const v of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, TETO_CORPO + 1]) {
      try {
        createPhoneHandler(montar({ maxBodyBytes: v }).options);
        aceitos.push(`maxBodyBytes=${String(v)}`);
      } catch {
        // esperado
      }
    }
    for (const v of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, MAX_TTL_MS + 1]) {
      try {
        createPhoneHandler(montar({ readTimeoutMs: v }).options);
        aceitos.push(`readTimeoutMs=${String(v)}`);
      } catch {
        // esperado
      }
    }
    expect(aceitos).toEqual([]);
    expect(() => createPhoneHandler(montar({ maxBodyBytes: TETO_CORPO }).options)).not.toThrow();
    expect(() => createPhoneHandler(montar({ readTimeoutMs: MAX_TTL_MS }).options)).not.toThrow();
  });

  it("copia as opções: mudá-las depois da construção não solta o teto do corpo", async () => {
    const { options } = montar();
    const { url } = await subir(options);
    options.maxBodyBytes = Number.NaN;
    const grande = JSON.stringify({ ...validBody(NONCE_A), lixo: "x".repeat(MAX_BODY * 2) });
    const r = await fetch(url, { method: "POST", body: grande, headers: { "content-type": "application/json" } });
    expect(r.status).toBe(400);
  });
});

describe("createPhoneHandler: leitura lenta do corpo (I-2)", () => {
  it("corpo que não termina: 400 dentro do prazo de leitura, nonce intacto", async () => {
    const { w, options } = montar({ readTimeoutMs: 50 });
    const { port, url } = await subir(options);
    const socket = connect(port, "127.0.0.1");
    const recebido = new Promise<string>((ok) => {
      let texto = "";
      socket.on("data", (d) => {
        texto += d.toString();
        if (texto.includes("\r\n\r\n")) ok(texto);
      });
      socket.on("close", () => ok(texto));
    });
    socket.write(
      "POST /phone HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{",
    );
    const resposta = await Promise.race([recebido, dorme(1_000).then(() => "PENDENTE")]);
    socket.destroy();
    expect(resposta.split("\r\n")[0]).toBe("HTTP/1.1 400 Bad Request");
    expect(w.calls).toHaveLength(0);
    const ok = await fetch(url, {
      method: "POST",
      body: JSON.stringify(validBody(NONCE_A)),
      headers: { "content-type": "application/json" },
    });
    expect(ok.status).toBe(200); // o nonce não foi gasto
  });
});

describe("createPhoneHandler: recusa antes da leitura fecha a conexão (I-3)", () => {
  it("429, 405 e Content-Type errado respondem `Connection: close`; o sucesso não", async () => {
    const { options } = montar({}, { max: 4, windowMs: 20_000 });
    const { url } = await subir(options);
    const json = { "content-type": "application/json" };
    const ok = await fetch(url, { method: "POST", body: JSON.stringify(validBody(NONCE_A)), headers: json });
    const metodo = await fetch(url, { method: "GET" });
    const tipo = await fetch(url, { method: "POST", body: "x", headers: { "content-type": "text/plain" } });
    await fetch(url, { method: "POST", body: "{}", headers: json }); // 4ª da cota
    const taxa = await fetch(url, { method: "POST", body: "{}", headers: json });
    expect({
      ok: [ok.status, ok.headers.get("connection")],
      metodo: [metodo.status, metodo.headers.get("connection")],
      tipo: [tipo.status, tipo.headers.get("connection")],
      taxa: [taxa.status, taxa.headers.get("connection")],
    }).toEqual({
      ok: [200, "keep-alive"],
      metodo: [405, "close"],
      tipo: [400, "close"],
      taxa: [429, "close"],
    });
  });
});

describe("handlePhonePost: timer do prazo (I-4)", () => {
  it("verificador que lança de forma síncrona nega e não deixa timer vivo", async () => {
    vi.useFakeTimers();
    const w = world();
    const deps = {
      ...w.deps,
      verifier: {
        verify: (): never => {
          throw new Error("síncrono");
        },
      },
    };
    expect(await handlePhonePost(validBody(NONCE_A), deps)).toEqual({ ok: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
