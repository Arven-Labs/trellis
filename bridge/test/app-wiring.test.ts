import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

// Espiões no lugar do SDK: provam que `createApp` SEM `deps` liga o verificador e o emissor
// do `sdk-client` à ponte (caminho de produção do `main.ts`). Não provam o SDK real.
const spies = vi.hoisted(() => ({ verify: vi.fn(), issue: vi.fn() }));
vi.mock("../src/sdk-client.js", () => ({
  createSdkVerifier: () => ({ verify: spies.verify }),
  createChallengeIssuer: () => spies.issue,
}));

import { RELAY_ACK_VALUE, RELAY_ACK_VAR, createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createLoginRenderer } from "../src/qr.js";
import type { Challenge } from "../src/types.js";
import { validEnv } from "./config-helpers.js";
import { NONCE_A, validBody } from "./helpers.js";

async function livre(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, "127.0.0.1", ok));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((ok) => probe.close(() => ok()));
  return port;
}

let aberta: App | undefined;
afterEach(async () => {
  const app = aberta;
  aberta = undefined;
  spies.verify.mockReset();
  spies.issue.mockReset();
  await new Promise<void>((ok) => {
    if (app === undefined) return ok();
    app.bridge.server.closeAllConnections();
    app.bridge.server.close(() => ok());
  });
});

describe("fiação de createApp (sem deps)", () => {
  it("a tela usa o emissor e o renderizador da ponte, e o /phone usa o verificador do SDK", async () => {
    const port = await livre();
    const base = `http://127.0.0.1:${port}`;
    const env = validEnv({
      [RELAY_ACK_VAR]: RELAY_ACK_VALUE,
      TRELLIS_LISTEN_HOST: "127.0.0.1",
      TRELLIS_LISTEN_PORT: String(port),
      TRELLIS_ISSUER: base,
      TRELLIS_ORIGIN: base,
    });
    const emitido: Challenge = {
      type: "challenge",
      nonce: NONCE_A,
      issuedAt: Date.now(),
      origin: base,
    };
    spies.issue.mockReturnValue(emitido);
    spies.verify.mockResolvedValue({ valid: false });

    const app = createApp(env);
    aberta = app;
    await new Promise<void>((ok) => app.bridge.server.listen(app.port, app.host, ok));

    const auth = await fetch(
      `${base}/auth?client_id=forgejo&response_type=code&scope=openid&redirect_uri=${encodeURIComponent(
        env["TRELLIS_REDIRECT_URI"] ?? "",
      )}&state=s`,
      { redirect: "manual" },
    );
    expect(auth.status).toBe(303);
    const cookies = auth.headers.getSetCookie().map((c) => c.split(";")[0] ?? "").join("; ");
    const tela = await fetch(new URL(auth.headers.get("location") ?? "", base), {
      headers: { cookie: cookies },
    });
    const html = await tela.text();

    // Emissor: foi chamado com o uid da interação, e o QR é o do desafio que ele devolveu.
    expect(spies.issue).toHaveBeenCalledTimes(1);
    const uid = new URL(auth.headers.get("location") ?? "", base).pathname.split("/").pop();
    expect(uid).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(spies.issue.mock.calls[0]?.[0]).toBe(uid);
    expect(html).toContain(createLoginRenderer(loadConfig(env))(emitido));

    // Verificador: o nonce só chega a ele se o desafio foi guardado pela ponte.
    const resposta = await fetch(`${base}/phone`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validBody(NONCE_A)),
    });
    await resposta.text();
    expect(spies.verify).toHaveBeenCalledTimes(1);
    expect(spies.verify.mock.calls[0]?.[0]).toMatchObject({ challenge: emitido });
  });

  it("com deps.verifier injetado, o /phone usa o injetado e não o do SDK", async () => {
    const port = await livre();
    const base = `http://127.0.0.1:${port}`;
    const env = validEnv({
      [RELAY_ACK_VAR]: RELAY_ACK_VALUE,
      TRELLIS_LISTEN_HOST: "127.0.0.1",
      TRELLIS_LISTEN_PORT: String(port),
      TRELLIS_ISSUER: base,
      TRELLIS_ORIGIN: base,
    });
    const emitido: Challenge = {
      type: "challenge",
      nonce: NONCE_A,
      issuedAt: Date.now(),
      origin: base,
    };
    spies.issue.mockReturnValue(emitido);
    const injetado = vi.fn().mockResolvedValue({ valid: false });

    const app = createApp(env, { verifier: { verify: injetado } });
    aberta = app;
    await new Promise<void>((ok) => app.bridge.server.listen(app.port, app.host, ok));

    const auth = await fetch(
      `${base}/auth?client_id=forgejo&response_type=code&scope=openid&redirect_uri=${encodeURIComponent(
        env["TRELLIS_REDIRECT_URI"] ?? "",
      )}&state=s`,
      { redirect: "manual" },
    );
    const cookies = auth.headers.getSetCookie().map((c) => c.split(";")[0] ?? "").join("; ");
    await (
      await fetch(new URL(auth.headers.get("location") ?? "", base), { headers: { cookie: cookies } })
    ).text();
    await (
      await fetch(`${base}/phone`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validBody(NONCE_A)),
      })
    ).text();

    expect(injetado).toHaveBeenCalledTimes(1);
    expect(spies.verify).not.toHaveBeenCalled();
  });
});
