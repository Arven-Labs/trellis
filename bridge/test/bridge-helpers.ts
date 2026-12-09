import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createBridge } from "../src/server.js";
import type { Bridge } from "../src/server.js";
import type { Challenge } from "../src/types.js";
import { CLIENT_SECRET, REDIRECT_URI, validConfig } from "./config-helpers.js";
import { FakeClock, approves, validBody } from "./helpers.js";
import type { VerifyImpl } from "./helpers.js";

export const DENIED_STATUS = 400;
export const DENIED_BODY = "Pedido inválido.";
export const ID_A = 8010n;
export const ID_B = 9007199254740993n;

async function livre(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, "127.0.0.1", ok));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((ok) => probe.close(() => ok()));
  return port;
}

const abertos: Bridge[] = [];
export async function fecharPontes(): Promise<void> {
  while (abertos.length > 0) {
    const bridge = abertos.pop();
    await new Promise<void>((ok) => {
      bridge?.server.closeAllConnections();
      bridge?.server.close(() => ok());
    });
  }
}

export interface Ponte extends Bridge {
  base: string;
  clock: FakeClock;
  emitidos: string[]; // uid de cada `issueChallenge` chamado
}

export async function subirPonte(
  options: {
    verify?: VerifyImpl;
    env?: Record<string, string | undefined>;
    // Desafio próprio (por exemplo com nonce repetido) no lugar do aleatório.
    desafio?: (uid: string, base: string) => Challenge;
    // Sobe sem relógio injetado: vale o monotônico de produção.
    semRelogio?: boolean;
  } = {},
): Promise<Ponte> {
  const port = await livre();
  const base = `http://127.0.0.1:${port}`;
  const config = validConfig({ TRELLIS_ISSUER: base, TRELLIS_ORIGIN: base, ...options.env });
  const clock = new FakeClock();
  const emitidos: string[] = [];
  const bridge = createBridge(config, {
    ...(options.semRelogio === true ? {} : { clock }),
    verifier: {
      verify: async (params) => {
        const impl = options.verify ?? approves(ID_A);
        return impl({
          challenge: params.challenge,
          response: { ...params.response },
          ttlMs: params.ttlMs,
        });
      },
    },
    issueChallenge: (uid): Challenge => {
      emitidos.push(uid);
      if (options.desafio !== undefined) return options.desafio(uid, base);
      return { type: "challenge", nonce: randomUUID(), issuedAt: Date.now(), origin: base };
    },
    renderLogin: (challenge) => `<p id="nonce">${challenge.nonce}</p>`,
  });
  await new Promise<void>((ok) => bridge.server.listen(port, "127.0.0.1", ok));
  abertos.push(bridge);
  return { ...bridge, base, clock, emitidos };
}

// Cookie jar mínimo (nome=valor): NÃO aplica `Path`, `SameSite`, `Secure` nem `Domain`, e
// reenvia todo cookie sempre. Vale para provar o que o SERVIDOR faz com o cookie; o que um
// navegador enviaria sob `SameSite=lax` não está medido. Duas interações no mesmo jar se
// sobrescrevem (`_interaction`): os testes de duas interações simultâneas usam um jar por interação, e só os de sessão viva reaproveitam o jar de propósito.
export class Jar {
  private readonly cookies = new Map<string, string>();
  absorb(res: Response): void {
    for (const linha of res.headers.getSetCookie()) {
      const [par = "", ...atributos] = linha.split(";").map((p) => p.trim());
      const igual = par.indexOf("=");
      if (igual < 0) continue;
      const nome = par.slice(0, igual);
      const valor = par.slice(igual + 1);
      const expirou = atributos.some((a) => /^expires=.*1970/i.test(a));
      if (valor === "" || expirou) this.cookies.delete(nome);
      else this.cookies.set(nome, valor);
    }
  }
  header(): string {
    return [...this.cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  }
  semCookie(nome: string): void {
    this.cookies.delete(nome);
  }
  tem(nome: string): boolean {
    return this.cookies.has(nome);
  }
}

export async function pedir(
  jar: Jar,
  url: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...init.headers };
  const cookie = jar.header();
  if (cookie !== "") headers["cookie"] = cookie;
  const res = await fetch(url, { redirect: "manual", ...init, headers });
  jar.absorb(res);
  return res;
}

// Abre uma autorização e devolve o uid da interação (o 303 vai para /interaction/<uid>).
export async function autorizar(
  base: string,
  jar: Jar,
  extra: Record<string, string> = {},
): Promise<{ uid: string; status: number; location: string }> {
  const query = new URLSearchParams({
    response_type: "code",
    scope: "openid email profile",
    state: "estado-1",
    client_id: "forgejo",
    redirect_uri: REDIRECT_URI,
    ...extra,
  });
  const res = await pedir(jar, `${base}/auth?${query.toString()}`);
  const location = res.headers.get("location") ?? "";
  const uid = /\/interaction\/([^/?#]+)/.exec(location)?.[1] ?? "";
  return { uid, status: res.status, location };
}

export function nonceDe(html: string): string {
  return /id="nonce">([^<]+)</.exec(html)?.[1] ?? "";
}

export async function aprovar(base: string, nonce: string): Promise<number> {
  const res = await fetch(`${base}/phone`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(validBody(nonce)),
  });
  await res.text();
  return res.status;
}

// Lê a tela da interação, aprova pelo "celular" e devolve o nonce usado.
export async function verTelaEAprovar(base: string, jar: Jar, uid: string): Promise<string> {
  const tela = await pedir(jar, `${base}/interaction/${uid}`);
  const nonce = nonceDe(await tela.text());
  await aprovar(base, nonce);
  return nonce;
}

export function finalizar(base: string, jar: Jar, uid: string): Promise<Response> {
  return pedir(jar, `${base}/interaction/${uid}/finish`, { method: "POST" });
}

// Segue a retomada (`/auth/<uid>`) até o redirect para o cliente e devolve o `code`.
export async function retomar(
  base: string,
  jar: Jar,
  location: string,
): Promise<{ status: number; location: string; code: string | undefined }> {
  const url = location.startsWith("http") ? location : `${base}${location}`;
  const res = await pedir(jar, url);
  const destino = res.headers.get("location") ?? "";
  const code = destino.startsWith(REDIRECT_URI)
    ? (new URL(destino).searchParams.get("code") ?? undefined)
    : undefined;
  return { status: res.status, location: destino, code };
}

// Como `retomar`, mas faz o que o navegador faria com a página de formulário
// auto-enviado (`formPost` do provedor, usada na troca de conta): lê `action` e os
// `input` ocultos, envia o POST e segue os redirects. A `trilha` diz o que aconteceu.
export async function seguirAteCode(
  base: string,
  jar: Jar,
  location: string,
  maxHops = 6,
): Promise<{ code: string | undefined; trilha: string[] }> {
  const trilha: string[] = [];
  let proximo: { url: string; form?: URLSearchParams } | undefined = {
    url: location.startsWith("http") ? location : `${base}${location}`,
  };
  for (let i = 0; i < maxHops && proximo !== undefined; i += 1) {
    const { url, form } = proximo;
    const res: Response = await pedir(
      jar,
      url,
      form === undefined
        ? {}
        : {
            method: "POST",
            body: form.toString(),
            headers: { "content-type": "application/x-www-form-urlencoded" },
          },
    );
    const destino = res.headers.get("location");
    const corpo = res.status === 200 ? await res.text() : (await res.text(), "");
    trilha.push(`${form === undefined ? "GET" : "POST"} ${url.replace(base, "")} -> ${res.status} ${destino ?? corpo.slice(0, 200)}`);
    if (destino !== null && destino.startsWith(REDIRECT_URI)) {
      return { code: new URL(destino).searchParams.get("code") ?? undefined, trilha };
    }
    if (destino !== null) {
      proximo = { url: destino.startsWith("http") ? destino : `${base}${destino}` };
      continue;
    }
    const acao = /<form[^>]*action="([^"]+)"/.exec(corpo)?.[1];
    if (acao === undefined) return { code: undefined, trilha };
    const campos = new URLSearchParams();
    for (const m of corpo.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) {
      campos.set(m[1] ?? "", m[2] ?? "");
    }
    proximo = { url: acao.replace(/&amp;/g, "&"), form: campos };
  }
  return { code: undefined, trilha };
}

export async function trocarPorToken(
  base: string,
  code: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const basic = Buffer.from(`forgejo:${CLIENT_SECRET}`).toString("base64");
  const res = await fetch(`${base}/token`, {
    method: "POST",
    headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
    }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

export function payloadDoIdToken(idToken: unknown): Record<string, unknown> {
  const parte = String(idToken).split(".")[1] ?? "";
  return JSON.parse(Buffer.from(parte, "base64url").toString("utf8")) as Record<string, unknown>;
}
