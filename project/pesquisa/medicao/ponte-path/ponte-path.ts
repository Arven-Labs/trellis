// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b-4): NAO MESCLAR. Vive so na branch mut/medicao-ponte-path.
// Chrome REAL (playwright-core, canal "chrome" do runner) contra a ponte (http://127.0.0.1:4000), SEM Forgejo:
// o cliente OIDC e este driver (redirect_uri http://127.0.0.1:4002/cb). Mede o `Path` dos cookies da ponte:
// (P1) atributos de cada cookie, (P2) duas interacoes em duas abas do MESMO contexto (o jar do `fetch` dos
// testes sobrescreve `_interaction`; o Chrome nao), (P3) o cabecalho `cookie` que o Chrome de fato envia, com
// controle positivo. Verificador e QR FALSOS. Saida `[cenario] chave=valor`, `RESULT ...`; codigo 1 se algum
// cenario nao chegou ao ponto medido. Valores de cookie saem mascarados (4 primeiros caracteres e tamanho).
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import type { BrowserContext, Page } from "playwright-core";

const BRIDGE = "http://127.0.0.1:4000";
const REDIRECT = "http://127.0.0.1:4002/cb";
const SECRET = process.env["BRIDGE_CLIENT_SECRET"] ?? "";

const say = (c: string, k: string, v: unknown): void => console.log(`[${c}] ${k}=${String(v)}`);
const deviceFor = (id: number): string => `0x${"0".repeat(36)}${id.toString(16).padStart(4, "0")}`;
const mask = (v: string): string => `${v.slice(0, 4)}…(${v.length})`;

async function phone(nonce: string, id: number): Promise<number> {
  const res = await fetch(`${BRIDGE}/phone`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      approved: true,
      nonce,
      signature: `0x${"cd".repeat(65)}`,
      deviceAddress: deviceFor(id),
      sessionSignature: `0x${"cd".repeat(65)}`,
    }),
  });
  return res.status;
}

async function subDoCode(code: string): Promise<string> {
  const res = await fetch(`${BRIDGE}/token`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`forgejo:${SECRET}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT }).toString(),
  });
  const body = (await res.json()) as { id_token?: string };
  if (body.id_token === undefined) throw new Error(`/token ${res.status} sem id_token`);
  const payload = JSON.parse(Buffer.from(body.id_token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    sub?: string;
  };
  return String(payload.sub);
}

// `ctx.cookies(url)` filtra tambem pelo Path da URL (so `/` aqui) e esconde os cookies de /interaction/<uid>:
// a 1a rodada (run 48316285901) deu 0 cookies por isso. Le todos e filtra pelo dominio.
async function todosDaPonte(ctx: BrowserContext): ReturnType<BrowserContext["cookies"]> {
  return (await ctx.cookies()).filter((k) => k.domain === "127.0.0.1");
}

async function cookiesDaPonte(ctx: BrowserContext, c: string, fase: string): Promise<void> {
  const todos = await todosDaPonte(ctx);
  say(c, `${fase}.n_cookies`, todos.length);
  for (const k of todos) {
    say(c, `${fase}.cookie`, `${k.name}=${mask(k.value)} path=${k.path} sameSite=${k.sameSite} httpOnly=${k.httpOnly} secure=${k.secure}`);
  }
}

// Abre /auth numa aba e devolve o uid da interacao e o nonce do QR falso.
async function abrirAuth(page: Page, state: string): Promise<{ uid: string; nonce: string }> {
  const q = new URLSearchParams({
    response_type: "code",
    scope: "openid email profile",
    state,
    client_id: "forgejo",
    redirect_uri: REDIRECT,
  });
  await page.goto(`${BRIDGE}/auth?${q.toString()}`, { waitUntil: "domcontentloaded", timeout: 15_000 });
  const uid = /\/interaction\/([^/?#]+)/.exec(page.url())?.[1] ?? "";
  if (uid === "") throw new Error(`sem uid na URL: ${page.url()}`);
  const nonce = (await page.locator("#nonce").innerText({ timeout: 15_000 })).trim();
  return { uid, nonce };
}

// Aprova pelo "celular", clica Continuar e devolve o `sub` que o /token entrega para o code que o Chrome trouxe.
async function concluir(page: Page, nonce: string, id: number, state: string): Promise<string> {
  const st = await phone(nonce, id);
  if (st !== 200) throw new Error(`/phone ${st}`);
  await page.getByRole("button", { name: "Continuar" }).click({ timeout: 15_000 });
  await page.waitForURL((u) => u.href.startsWith(REDIRECT), { timeout: 15_000, waitUntil: "commit" });
  const url = new URL(page.url());
  if (url.searchParams.get("state") !== state) throw new Error(`state trocado: ${url.searchParams.get("state")}`);
  const code = url.searchParams.get("code");
  if (code === null) throw new Error(`sem code: ${page.url()}`);
  return subDoCode(code);
}

let falhou = false;
async function cenario(nome: string, corpo: () => Promise<void>): Promise<void> {
  try {
    await corpo();
    console.log(`RESULT ${nome} OK`);
  } catch (e) {
    falhou = true;
    console.log(`RESULT ${nome} FALHOU: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  }
}
function exige(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

const cb = createServer((_req, res) => {
  res.setHeader("content-type", "text/plain");
  res.end("cb");
});
await new Promise<void>((ok) => cb.listen(4002, "127.0.0.1", ok));

const browser = await chromium.launch({ channel: "chrome", headless: true });
console.log(`CHROME ${browser.version()}`);

await cenario("P1 atributos dos cookies da ponte em cada fase", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const { uid, nonce } = await abrirAuth(page, "p1");
  say("P1", "uid", mask(uid));
  await cookiesDaPonte(ctx, "P1", "na_tela_do_qr");
  const sub = await concluir(page, nonce, 8010, "p1");
  say("P1", "sub", sub);
  await cookiesDaPonte(ctx, "P1", "depois_do_callback");
  exige(sub === "8010", `sub inesperado: ${sub}`);
  await ctx.close();
});

for (const ordem of ["A depois B", "B depois A"] as const) {
  await cenario(`P2 duas interacoes em duas abas do mesmo contexto (${ordem})`, async () => {
    const c = ordem === "A depois B" ? "P2" : "P2b";
    const ctx = await browser.newContext();
    const pa = await ctx.newPage();
    const a = await abrirAuth(pa, "sa");
    const pb = await ctx.newPage();
    const b = await abrirAuth(pb, "sb");
    say(c, "uid_A", mask(a.uid));
    say(c, "uid_B", mask(b.uid));
    exige(a.uid !== b.uid && a.nonce !== b.nonce, "as duas interacoes nao sao distintas");
    await cookiesDaPonte(ctx, c, "duas_abertas");
    const nInter = (await todosDaPonte(ctx)).filter((k) => k.name === "_interaction").length;
    say(c, "n_cookies__interaction", nInter);
    exige(nInter === 2, `esperava 2 cookies _interaction coexistindo, vieram ${nInter}`);
    const primeira = ordem === "A depois B" ? { p: pa, i: a, id: 8010, st: "sa" } : { p: pb, i: b, id: 8011, st: "sb" };
    const segunda = ordem === "A depois B" ? { p: pb, i: b, id: 8011, st: "sb" } : { p: pa, i: a, id: 8010, st: "sa" };
    const s1 = await concluir(primeira.p, primeira.i.nonce, primeira.id, primeira.st);
    say(c, "sub_da_primeira", `${s1} (esperado ${primeira.id})`);
    const s2 = await concluir(segunda.p, segunda.i.nonce, segunda.id, segunda.st);
    say(c, "sub_da_segunda", `${s2} (esperado ${segunda.id})`);
    exige(s1 === String(primeira.id) && s2 === String(segunda.id), "o sub de uma aba nao e o da propria interacao");
    await ctx.close();
  });
}

await cenario("P3 o cabecalho cookie que o Chrome envia (com controle positivo)", async () => {
  const ctx = await browser.newContext();
  const pa = await ctx.newPage();
  const a = await abrirAuth(pa, "sa");
  const pb = await ctx.newPage();
  const b = await abrirAuth(pb, "sb");
  const jar = await todosDaPonte(ctx);
  const valorDe = (path: string): string => jar.find((k) => k.name === "_interaction" && k.path === path)?.value ?? "";
  const vA = valorDe(`/interaction/${a.uid}`);
  const vB = valorDe(`/interaction/${b.uid}`);
  say("P3", "valor_A_achado_pelo_path", vA !== "");
  say("P3", "valor_B_achado_pelo_path", vB !== "");
  exige(vA !== "" && vB !== "" && vA !== vB, "nao achei os dois cookies pelo Path previsto");

  // Le o cabecalho `cookie` que o Chrome mandou na navegacao (allHeaders traz o que foi para a rede).
  async function cabecalho(page: Page, url: string): Promise<string> {
    const pedido = page.waitForRequest((r) => r.url() === url && r.isNavigationRequest(), { timeout: 15_000 });
    const nav = page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined);
    const h = await (await pedido).allHeaders();
    await nav;
    return h["cookie"] ?? "";
  }
  const naB = await cabecalho(pb, `${BRIDGE}/interaction/${b.uid}`);
  say("P3", "em_/interaction/<B>.tem_valor_de_B (controle positivo)", naB.includes(vB));
  say("P3", "em_/interaction/<B>.tem_valor_de_A", naB.includes(vA));
  const naA = await cabecalho(pa, `${BRIDGE}/interaction/${a.uid}`);
  say("P3", "em_/interaction/<A>.tem_valor_de_A (controle positivo)", naA.includes(vA));
  say("P3", "em_/interaction/<A>.tem_valor_de_B", naA.includes(vB));
  const fora = await cabecalho(pa, `${BRIDGE}/.well-known/openid-configuration`);
  say("P3", "fora_de_/interaction.tem__interaction", fora.includes("_interaction="));
  exige(naB.includes(vB) && naA.includes(vA), "controle positivo falhou: o cookie do proprio caminho nao foi enviado");
  exige(!naB.includes(vA) && !naA.includes(vB), "o Chrome enviou o cookie da OUTRA interacao");
  exige(!fora.includes(vA) && !fora.includes(vB), "o Chrome enviou _interaction fora de /interaction");
  await ctx.close();
});

await browser.close();
cb.close();
console.log(`TOTAL ${falhou ? "COM FALHA" : "SEM FALHA"}`);
process.exit(falhou ? 1 : 0);
