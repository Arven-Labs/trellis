import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createProvider } from "../src/provider.js";
import { CLIENT_SECRET, REDIRECT_URI, validConfig } from "./config-helpers.js";

// Servidor real em porta efêmera: o issuer precisa conhecer a porta antes de o
// provedor existir, então reservamos a porta, a soltamos e sobe nela em seguida.
async function livre(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, "127.0.0.1", ok));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((ok) => probe.close(() => ok()));
  return port;
}

const abertos: Server[] = [];
afterEach(async () => {
  while (abertos.length > 0) {
    const server = abertos.pop();
    await new Promise<void>((ok) => server?.close(() => ok()));
  }
});

async function subir() {
  const port = await livre();
  const base = `http://127.0.0.1:${port}`;
  const config = validConfig({ TRELLIS_ISSUER: base, TRELLIS_ORIGIN: base });
  const provider = createProvider(config);
  const server = createServer(provider.callback());
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  abertos.push(server);
  return { base, config };
}

function authorizeUrl(base: string, params: Record<string, string>): string {
  const query = new URLSearchParams({
    response_type: "code",
    scope: "openid email profile",
    state: "estado-1",
    client_id: "forgejo",
    redirect_uri: REDIRECT_URI,
    ...params,
  });
  return `${base}/auth?${query.toString()}`;
}

describe("provedor OIDC em servidor real", () => {
  it("as rotas de interação de desenvolvimento dão 404", async () => {
    const { base } = await subir();
    // Premissa: o servidor responde (a discovery existe), então o 404 não é "nada subiu".
    expect((await fetch(`${base}/.well-known/openid-configuration`)).status).toBe(200);
    const respostas: string[] = [];
    for (const caminho of ["/interaction/qualquer-uid", "/interaction/qualquer-uid/login"]) {
      for (const metodo of ["GET", "POST"]) {
        const r = await fetch(`${base}${caminho}`, { method: metodo, redirect: "manual" });
        if (r.status !== 404) respostas.push(`${metodo} ${caminho} -> ${r.status}`);
      }
    }
    expect(respostas).toEqual([]);
  });

  it("a discovery usa o issuer da configuração e não oferece grupos, nome de usuário nem foto", async () => {
    const { base } = await subir();
    const r = await fetch(`${base}/.well-known/openid-configuration`);
    const doc = (await r.json()) as { issuer: string; claims_supported?: string[] };
    expect(doc.issuer).toBe(base);
    const claims = doc.claims_supported ?? [];
    expect(claims).toContain("nickname");
    expect(claims).toContain("email");
    const proibidos = ["groups", "preferred_username", "picture"].filter((c) => claims.includes(c));
    expect(proibidos).toEqual([]);
  });

  it("authorize sem sessão manda para /interaction/<uid> e põe o cookie _interaction HttpOnly", async () => {
    const { base } = await subir();
    const r = await fetch(authorizeUrl(base, {}), { redirect: "manual" });
    const location = r.headers.get("location") ?? "";
    const cookies = r.headers.getSetCookie();
    const interacao = cookies.find((c) => c.startsWith("_interaction="));
    expect({ status: r.status, location: location.replace(/[0-9A-Za-z_-]{10,}$/, "<uid>") }).toEqual({
      status: 303,
      location: "/interaction/<uid>", // relativo (medido no CI, run 48125651691)
    });
    expect(interacao).toBeDefined();
    expect(interacao?.toLowerCase()).toContain("httponly");
  });

  it("recusa redirect_uri parecida com a registrada e não redireciona para ela", async () => {
    const { base } = await subir();
    // Premissa: com a redirect_uri exata o authorize segue (303 para a interação).
    const ok = await fetch(authorizeUrl(base, {}), { redirect: "manual" });
    expect(ok.status).toBe(303);
    const redirecionou: string[] = [];
    for (const ruim of [
      `${REDIRECT_URI}/`,
      `${REDIRECT_URI}x`,
      `${REDIRECT_URI}?a=1`,
      REDIRECT_URI.replace("forge.", "forge2."),
      "https://atacante.example.invalid/cb",
      REDIRECT_URI.replace("https://", "http://"),
    ]) {
      const r = await fetch(authorizeUrl(base, { redirect_uri: ruim }), { redirect: "manual" });
      const location = r.headers.get("location") ?? "";
      if ([301, 302, 303, 307, 308].includes(r.status) || location.startsWith(ruim)) {
        redirecionou.push(`${ruim} -> ${r.status} ${location}`);
      }
    }
    expect(redirecionou).toEqual([]);
  });

  it("recusa client_id desconhecido sem redirecionar", async () => {
    const { base } = await subir();
    const ok = await fetch(authorizeUrl(base, {}), { redirect: "manual" });
    expect(ok.status).toBe(303); // premissa
    const r = await fetch(authorizeUrl(base, { client_id: "outro" }), { redirect: "manual" });
    expect({ status: r.status, redireciona: r.headers.has("location") }).toEqual({
      status: 400,
      redireciona: false,
    });
  });

  it("o endpoint de token recusa segredo errado (401) e, com o segredo certo, só reclama do código", async () => {
    const { base } = await subir();
    const pedir = async (segredo: string) => {
      const basic = Buffer.from(`forgejo:${segredo}`).toString("base64");
      const r = await fetch(`${base}/token`, {
        method: "POST",
        headers: {
          authorization: `Basic ${basic}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: "codigo-que-nao-existe",
          redirect_uri: REDIRECT_URI,
        }).toString(),
      });
      return { status: r.status, corpo: (await r.json()) as { error?: string } };
    };
    // Premissa: com o segredo certo a autenticação do cliente passa (o erro é do código).
    expect(await pedir(CLIENT_SECRET)).toEqual({ status: 400, corpo: expect.objectContaining({ error: "invalid_grant" }) });
    const errado = await pedir(`${CLIENT_SECRET}x`);
    expect(errado.status).toBe(401);
    expect(errado.corpo.error).toBe("invalid_client");
  });
});
