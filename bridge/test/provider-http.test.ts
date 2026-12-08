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

async function subir(overrides: Record<string, string | undefined> = {}) {
  const port = await livre();
  const base = `http://127.0.0.1:${port}`;
  const config = validConfig({ TRELLIS_ISSUER: base, TRELLIS_ORIGIN: base, ...overrides });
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
  // TEMPORÁRIO: a 2b monta `/interaction/:uid` (a nossa tela de login), e este
  // teste passa a ser reescrito por prova positiva (a rota da 2b responde e as de
  // desenvolvimento, `/interaction/:uid/login` e `/confirm`, continuam 404). Hoje a
  // prova de que o 404 vem de `enabled: false` é o teste de configuração.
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

  it("a discovery não anuncia o que a ponte desligou (PAR, DPoP, logout, offline_access)", async () => {
    const { base } = await subir();
    const doc = (await (await fetch(`${base}/.well-known/openid-configuration`)).json()) as Record<
      string,
      unknown
    >;
    // `email` e `profile` vêm de `claims`; `offline_access` (refresh) é o que sai.
    const escopos = (doc["scopes_supported"] as string[] | undefined) ?? [];
    expect({
      sem: escopos.filter((s) => s === "offline_access"),
      tem: ["openid", "email", "profile"].filter((s) => escopos.includes(s)),
    }).toEqual({ sem: [], tem: ["openid", "email", "profile"] });
    const anunciados = [
      "pushed_authorization_request_endpoint",
      "dpop_signing_alg_values_supported",
      "end_session_endpoint",
      "introspection_endpoint",
      "revocation_endpoint",
      "registration_endpoint",
    ].filter((campo) => campo in doc);
    expect(anunciados).toEqual([]);
  });

  it("o cliente estático é válido para o provedor (a 1ª requisição não é a primeira validação)", async () => {
    const config = validConfig();
    const provider = createProvider(config);
    const client = await provider.Client.find(config.clientId);
    expect(client?.clientId).toBe("forgejo");
  });

  it("cookies: Secure só quando a ponte está atrás de proxy TLS confiável e o proxy diz https", async () => {
    const pedir = async (proxy: "true" | "false", cabecalhos: Record<string, string>) => {
      const { base } = await subir({ TRELLIS_BEHIND_PROXY: proxy });
      const r = await fetch(authorizeUrl(base, {}), { redirect: "manual", headers: cabecalhos });
      const cookies = r.headers.getSetCookie().filter((c) => c.startsWith("_interaction="));
      return { status: r.status, secure: cookies.map((c) => /;\s*secure/i.test(c)) };
    };
    const comProxyEHeader = await pedir("true", { "x-forwarded-proto": "https" });
    const comProxySemHeader = await pedir("true", {});
    const semProxyComHeader = await pedir("false", { "x-forwarded-proto": "https" });
    expect({ comProxyEHeader, comProxySemHeader, semProxyComHeader }).toEqual({
      comProxyEHeader: { status: 303, secure: [true] },
      comProxySemHeader: { status: 303, secure: [false] },
      semProxyComHeader: { status: 303, secure: [false] },
    });
  });

  it("só aceita o fluxo de código: response_type=id_token e grant_type=refresh_token são recusados", async () => {
    const { base } = await subir();
    const ok = await fetch(authorizeUrl(base, {}), { redirect: "manual" });
    expect(ok.status).toBe(303); // premissa: o pedido de código segue
    const implicito = await fetch(authorizeUrl(base, { response_type: "id_token", nonce: "n-1" }), {
      redirect: "manual",
    });
    const location = implicito.headers.get("location") ?? "";
    // Recusa de fato (e não um 400 qualquer): o erro tem de ser `unsupported_response_type`,
    // no `location` ou no corpo. O texto inteiro vai na mensagem se a premissa falhar.
    const corpo = await implicito.text();
    const visto = `status=${implicito.status} location=${location} corpo=${corpo.slice(0, 300)}`;
    expect({ interacao: location.includes("/interaction/"), temToken: /[#?&]id_token=/.test(location) }).toEqual({
      interacao: false,
      temToken: false,
    });
    // Medido no CI (run 48130147823): `error=invalid_request` com a descrição abaixo,
    // devolvido no fragmento da redirect_uri registrada (response_type=id_token usa fragmento).
    expect(location).toMatch(/^https:\/\/forge\.example\.invalid\/user\/oauth2\/trellis\/callback#error=invalid_request&/);
    expect(visto).toContain("requested+response_type+is+not+allowed+for+this+client");
    const basic = Buffer.from(`forgejo:${CLIENT_SECRET}`).toString("base64");
    const r = await fetch(`${base}/token`, {
      method: "POST",
      headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: "qualquer" }).toString(),
    });
    expect({ status: r.status, erro: ((await r.json()) as { error?: string }).error }).toEqual({
      status: 400,
      // Medido no CI: com `scopes: ["openid"]` o servidor nem oferece o grant (run
      // 48128086555); antes dessa mudança era `unauthorized_client` (run 48127636680).
      erro: "unsupported_grant_type",
    });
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
