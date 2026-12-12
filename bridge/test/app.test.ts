import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { RELAY_ACK_VALUE, RELAY_ACK_VAR, createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { CLIENT_SECRET, COOKIE_KEY, validEnv } from "./config-helpers.js";

async function livre(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, "127.0.0.1", ok));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((ok) => probe.close(() => ok()));
  return port;
}

function envDaApp(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return validEnv({
    [RELAY_ACK_VAR]: RELAY_ACK_VALUE,
    TRELLIS_LISTEN_HOST: "127.0.0.1",
    TRELLIS_LISTEN_PORT: "8080",
    ...extra,
  });
}

function mensagem(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return "(não lançou)";
}

const abertas: App[] = [];
afterEach(async () => {
  while (abertas.length > 0) {
    const app = abertas.pop();
    await new Promise<void>((ok) => {
      app?.bridge.server.closeAllConnections();
      app?.bridge.server.close(() => ok());
    });
  }
});

describe("trava do relay de QR (C1)", () => {
  it("o nome e o valor da trava são os que o README documenta (literais, não importados)", () => {
    expect(RELAY_ACK_VAR).toBe("TRELLIS_POC_RELAY_ACCEPTED");
    expect(RELAY_ACK_VALUE).toBe("accept-qr-relay-poc-only");
  });

  it("sem a variável, a ponte recusa subir e a mensagem cita o nome da variável e o relay", () => {
    const m = mensagem(() => createApp(envDaApp({ [RELAY_ACK_VAR]: undefined })));
    expect(m).toContain(RELAY_ACK_VAR);
    expect(m).toContain("relay");
  });

  it("qualquer valor diferente do exato recusa", () => {
    const aceitos = ["", "true", "yes", "1", RELAY_ACK_VALUE.toUpperCase(), ` ${RELAY_ACK_VALUE}`, `${RELAY_ACK_VALUE} `]
      .filter((v) => mensagem(() => createApp(envDaApp({ [RELAY_ACK_VAR]: v }))) === "(não lançou)");
    expect(aceitos).toEqual([]);
  });

  it("a recusa vem antes de ler o resto: sem a trava e sem configuração, a mensagem é a da trava", () => {
    const m = mensagem(() => createApp({}));
    expect(m).toContain(RELAY_ACK_VAR);
  });

  it("a mensagem de recusa não cita segredo", () => {
    const m = mensagem(() => createApp(envDaApp({ [RELAY_ACK_VAR]: "nao" })));
    // Premissa: a recusa existe (sem ela, "não lançou" também não cita segredo).
    expect(m).toContain(RELAY_ACK_VAR);
    expect([CLIENT_SECRET, COOKIE_KEY].filter((s) => m.includes(s))).toEqual([]);
  });
});

describe("endereço de escuta", () => {
  it("lê host e porta das variáveis obrigatórias", () => {
    const app = createApp(envDaApp({ TRELLIS_LISTEN_HOST: "0.0.0.0", TRELLIS_LISTEN_PORT: "9090" }));
    expect({ host: app.host, port: app.port }).toEqual({ host: "0.0.0.0", port: 9090 });
  });

  it("host ausente ou vazio recusa, citando o nome", () => {
    const ruins = ["TRELLIS_LISTEN_HOST"].flatMap(() =>
      [undefined, ""].filter(
        (v) => !mensagem(() => createApp(envDaApp({ TRELLIS_LISTEN_HOST: v }))).includes("TRELLIS_LISTEN_HOST"),
      ),
    );
    expect(ruins).toEqual([]);
  });

  it("porta fora de 1 a 65535, não inteira ou ausente recusa, citando o nome", () => {
    const ruins = [undefined, "", "0", "-1", "65536", "80.5", "8o8o", "0x50", " 80", "1e3", "080", "0080", "+80", "80 "].filter(
      (v) => !mensagem(() => createApp(envDaApp({ TRELLIS_LISTEN_PORT: v }))).includes("TRELLIS_LISTEN_PORT"),
    );
    expect(ruins).toEqual([]);
  });

  it("os limites 1 e 65535 são aceitos", () => {
    const ports = ["1", "65535"].map((p) => createApp(envDaApp({ TRELLIS_LISTEN_PORT: p })).port);
    expect(ports).toEqual([1, 65535]);
  });
});

describe("montagem", () => {
  it("com a trava e um verificador injetado, a ponte responde a discovery com o issuer da configuração", async () => {
    const port = await livre();
    const base = `http://127.0.0.1:${port}`;
    const app = createApp(
      envDaApp({ TRELLIS_ISSUER: base, TRELLIS_ORIGIN: base, TRELLIS_LISTEN_PORT: String(port) }),
      { verifier: { verify: async () => ({ valid: false }) } },
    );
    abertas.push(app);
    await new Promise<void>((ok) => app.bridge.server.listen(app.port, app.host, ok));
    const r = await fetch(`${base}/.well-known/openid-configuration`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { issuer: string }).issuer).toBe(base);
  });

  it("a tela de login (sem sessão) mostra o QR do SDK real, não um texto fixo", async () => {
    const port = await livre();
    const base = `http://127.0.0.1:${port}`;
    const app = createApp(
      envDaApp({ TRELLIS_ISSUER: base, TRELLIS_ORIGIN: base, TRELLIS_LISTEN_PORT: String(port) }),
      { verifier: { verify: async () => ({ valid: false }) } },
    );
    abertas.push(app);
    await new Promise<void>((ok) => app.bridge.server.listen(app.port, app.host, ok));
    const auth = await fetch(
      `${base}/auth?client_id=forgejo&response_type=code&scope=openid&redirect_uri=${encodeURIComponent(
        envDaApp()["TRELLIS_REDIRECT_URI"] ?? "",
      )}&state=s`,
      { redirect: "manual" },
    );
    expect(auth.status).toBe(303);
    const cookies = auth.headers.getSetCookie().map((c) => c.split(";")[0] ?? "").join("; ");
    const tela = await fetch(new URL(auth.headers.get("location") ?? "", base), {
      headers: { cookie: cookies },
    });
    const html = await tela.text();
    expect(tela.status).toBe(200);
    expect(html).toContain("<svg");
    expect(html).toContain("Escaneie o QR com o app TruthID");
  });
});
