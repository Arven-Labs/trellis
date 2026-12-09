// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b-2): NAO MESCLAR. Vive so na branch mut/medicao-forgejo-navegador.
// Dirige um Chrome REAL (playwright-core, canal "chrome" do runner) entre o Forgejo 15 (http://localhost:3000)
// e a ponte (http://127.0.0.1:4000, e 4001 com `form-action 'self'` so no controle). Hosts diferentes =
// sites diferentes para o SameSite (a 3b usava `localhost` dos dois lados, entao a regra nem entrava).
// Verificador e QR FALSOS: nao mede o TruthID nem o relay. Saida: `[cenario] chave=valor` e
// `RESULT cenario OK|FALHOU`; codigo 1 se algum cenario nao chegou ao ponto medido.
import { chromium } from "playwright-core";
import type { BrowserContext, Page, Request } from "playwright-core";

function need(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`falta a variavel ${name}`);
  return value;
}

const FORGEJO = "http://localhost:3000";
const BRIDGE_A = "http://127.0.0.1:4000"; // CSP atual (sem form-action)
const BRIDGE_B = "http://127.0.0.1:4001"; // mesma ponte com `form-action 'self'` acrescentado (controle)
const ADMIN_AUTH = `Basic ${Buffer.from(`adm:${need("ADMIN_PW")}`).toString("base64")}`;

const say = (c: string, k: string, v: unknown): void => console.log(`[${c}] ${k}=${String(v)}`);
const deviceFor = (id: number): string => `0x${"0".repeat(36)}${id.toString(16).padStart(4, "0")}`;

async function phone(bridge: string, nonce: string, id: number): Promise<number> {
  const res = await fetch(`${bridge}/phone`, {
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

async function adminUsers(): Promise<string[]> {
  const res = await fetch(`${FORGEJO}/api/v1/admin/users?limit=50`, { headers: { authorization: ADMIN_AUTH } });
  return ((await res.json()) as Array<{ login: string }>).map((u) => u.login);
}

// O que o Chrome ENVIOU a cada requisicao ao host da ponte (cookies incluidos).
interface Sent {
  method: string;
  nav: boolean;
  url: string;
  cookies: string;
}
function recorder(page: Page, bridgeHost: string): Sent[] {
  const log: Sent[] = [];
  page.on("request", (req: Request) => {
    if (new URL(req.url()).host !== bridgeHost) return;
    void req.allHeaders().then((h) => {
      const names = (h["cookie"] ?? "")
        .split(";")
        .map((c) => c.trim().split("=")[0])
        .filter((n) => n !== undefined && n !== "");
      log.push({
        method: req.method(),
        nav: req.isNavigationRequest(),
        url: new URL(req.url()).pathname.replace(/^(\/(?:interaction|auth))\/[^/]+/, "$1/<uid>"),
        cookies: names.join(","),
      });
    });
  });
  return log;
}

function watch(page: Page, c: string): string[] {
  const csp: string[] = [];
  page.on("console", (m) => {
    if (/content security policy|form-action|refused to/i.test(m.text())) {
      csp.push(m.text().slice(0, 240));
      say(c, "console.csp", m.text().slice(0, 240));
    }
  });
  page.on("pageerror", (e) => say(c, "pageerror", e.message.slice(0, 200)));
  page.on("requestfailed", (r) => say(c, "requestfailed", `${r.method()} ${new URL(r.url()).host}${new URL(r.url()).pathname} ${r.failure()?.errorText ?? ""}`));
  return csp;
}

interface LoginResult {
  ok: boolean;
  reason: string;
  login: string | undefined;
}

// Login pelo caminho do usuario: navegacao de topo para /user/oauth2/<fonte>, a tela do QR, o
// POST do celular (fora do navegador), o botao "Continuar" (o meta refresh de 3 s o revela).
async function login(c: string, page: Page, src: string, bridge: string, id: number): Promise<LoginResult> {
  // Rodada 1: `page.goto` e navegacao DIGITADA, que o Chrome isenta de SameSite (o cookie strict foi
  // enviado no 1o salto). O usuario CLICA no link da pagina do Forgejo, e essa e a navegacao entre sites.
  await page.goto(`${FORGEJO}/user/login`, { waitUntil: "load" });
  const link = page.locator(`a[href$="/user/oauth2/${src}"]`).first();
  if ((await link.count()) > 0) {
    say(c, "entrada", "clique no link do Forgejo");
    await link.click();
    await page.waitForLoadState("load");
  } else {
    say(c, "entrada", "link NAO achado; usando page.goto (navegacao digitada: SameSite nao vale)");
    await page.goto(`${FORGEJO}/user/oauth2/${src}`, { waitUntil: "load" });
  }
  if (!page.url().startsWith(`${bridge}/interaction/`)) {
    return { ok: false, reason: `nao chegou a tela do QR: ${new URL(page.url()).host}${new URL(page.url()).pathname}`, login: undefined };
  }
  const nonce = (await page.locator("#nonce").innerText({ timeout: 5000 })).trim();
  say(c, "phone.status", await phone(bridge, nonce, id));
  const button = page.getByRole("button", { name: "Continuar" });
  try {
    await button.click({ timeout: 15_000 });
  } catch {
    return { ok: false, reason: "o botao Continuar nao apareceu em 15 s", login: undefined };
  }
  try {
    await page.waitForURL((u) => u.host === "localhost:3000", { timeout: 10_000 });
  } catch {
    return { ok: false, reason: `o navegador nao chegou ao Forgejo; parou em ${new URL(page.url()).host}${new URL(page.url()).pathname}`, login: undefined };
  }
  const settings = await page.goto(`${FORGEJO}/user/settings`);
  const who = /tid-\d+/.exec(await page.content())?.[0];
  return { ok: settings?.status() === 200 && who !== undefined, reason: `settings ${settings?.status()}`, login: who };
}

// Pelo contexto de requisicoes (mesmos cookies, sem navegar a pagina): a rodada 1 corria contra
// as navegacoes proprias do Forgejo ("Navigation ... is interrupted by another navigation").
async function sessionAlive(ctx: BrowserContext): Promise<boolean> {
  const r = await ctx.request.get(`${FORGEJO}/user/settings`, { maxRedirects: 0 });
  return r.status() === 200;
}

let falhou = false;
async function cenario(nome: string, corpo: () => Promise<void>): Promise<void> {
  try {
    await corpo();
    console.log(`RESULT ${nome} OK`);
  } catch (e) {
    falhou = true;
    console.log(`RESULT ${nome} FALHOU: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function exige(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
console.log(`CHROME ${browser.version()}`);

async function novoContexto(): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  // Sondas SameSite no host da ponte: lax e strict (o controle de que o Chrome aplica a regra).
  await ctx.addCookies([
    { name: "sonda_lax", value: "1", domain: "127.0.0.1", path: "/", sameSite: "Lax" },
    { name: "sonda_strict", value: "1", domain: "127.0.0.1", path: "/", sameSite: "Strict" },
  ]);
  return { ctx, page: await ctx.newPage() };
}

// N1 + N3: o fluxo feliz com a CSP atual, e o que o Chrome enviou a cada requisicao a ponte.
const principal = await novoContexto();
await cenario("N1 login no Chrome com a CSP atual (8010)", async () => {
  const sent = recorder(principal.page, "127.0.0.1:4000");
  const csp = watch(principal.page, "N1");
  const r = await login("N1", principal.page, "trellis", BRIDGE_A, 8010);
  say("N1", "resultado", `${r.ok} ${r.reason} login=${r.login}`);
  await new Promise((ok) => setTimeout(ok, 500));
  for (const s of sent) say("N3", "enviou", `${s.method}${s.nav ? "(nav)" : ""} ${s.url} cookies=[${s.cookies}]`);
  const cookies = await principal.ctx.cookies(BRIDGE_A);
  for (const k of cookies) say("N3", "cookie.guardado", `${k.name} sameSite=${k.sameSite} httpOnly=${k.httpOnly} path=${k.path}`);
  say("N2", "violacoes_csp_com_a_csp_atual", csp.length);
  exige(r.ok && r.login === "tid-8010", `o login no Chrome nao fechou: ${r.reason}`);
});

// N4: logout. Primeiro SEM token (o que o roteiro da 3b fez), depois pelo controle real da pagina.
await cenario("N4 logout no Forgejo pelo Chrome", async () => {
  const p = principal.page;
  say("N4", "sessao_viva_antes", await sessionAlive(principal.ctx));
  const csrfCookie = (await principal.ctx.cookies(FORGEJO)).map((k) => k.name).filter((n) => /csrf/i.test(n));
  say("N4", "cookies_csrf_do_forgejo", csrfCookie.join(",") || "(nenhum)");
  const sem = await principal.ctx.request.post(`${FORGEJO}/user/logout`);
  say("N4", "post_sem_token.status", sem.status());
  const viva = await sessionAlive(principal.ctx);
  say("N4", "sessao_viva_depois_do_post_sem_token", viva);
  if (!viva) {
    const again = await login("N4b", p, "trellis", BRIDGE_A, 8010);
    say("N4", "pede_qr_de_novo_e_reloga", `${again.ok} ${again.login}`);
    exige(again.ok, `o novo login nao fechou: ${again.reason}`);
  }
  await p.goto(`${FORGEJO}/`, { waitUntil: "load" });
  const alvos = p.locator('[href*="logout"], [data-url*="logout"], form[action*="logout"]');
  say("N4", "elementos_com_logout", await alvos.count());
  if ((await alvos.count()) > 0) {
    const primeiro = alvos.first();
    say("N4", "primeiro_elemento", `href=${await primeiro.getAttribute("href")} data-url=${await primeiro.getAttribute("data-url")} action=${await primeiro.getAttribute("action")}`);
  }
  const alvo = p.locator('[data-url$="/user/logout"], a[href$="/user/logout"], form[action$="/user/logout"] [type="submit"], form[action$="/user/logout"] button').first();
  const achou = (await alvo.count()) > 0;
  say("N4", "controle_de_logout_na_pagina", achou ? "achado" : "nao achado");
  if (achou) {
    try {
      await alvo.click({ timeout: 5000 });
    } catch (e) {
      say("N4", "clique", `falhou: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
    await p.waitForLoadState("load").catch(() => undefined);
    say("N4", "sessao_viva_depois_do_clique", await sessionAlive(principal.ctx));
  }
});

// N2 (controle): a mesma ponte com `form-action 'self'`. Se o Chrome bloquear o 303 para o Forgejo,
// a decisao "sem form-action" fica provada necessaria; se nao bloquear, a premissa do ADR cai.
await cenario("N2 controle: CSP com form-action 'self'", async () => {
  const b = await novoContexto();
  const csp = watch(b.page, "N2");
  const r = await login("N2", b.page, "trellis-fa", BRIDGE_B, 8010);
  say("N2", "com_form_action_self", `${r.ok ? "LOGIN FECHOU" : "LOGIN NAO FECHOU"}: ${r.reason}; violacoes_csp=${csp.length}`);
  await b.ctx.close();
});

// N5: controle negativo. Identidade fora da lista: o Chrome nao pode chegar a um "Continuar" que funcione.
await cenario("N5 fora da allowlist (9999), controle negativo", async () => {
  const b = await novoContexto();
  const p = b.page;
  await p.goto(`${FORGEJO}/user/oauth2/trellis`, { waitUntil: "load" });
  exige(p.url().startsWith(`${BRIDGE_A}/interaction/`), "nao chegou a tela do QR");
  const nonce = (await p.locator("#nonce").innerText()).trim();
  say("N5", "phone.status", await phone(BRIDGE_A, nonce, 9999));
  await new Promise((ok) => setTimeout(ok, 7000)); // dois meta refresh de 3 s
  const botao = await p.getByRole("button", { name: "Continuar" }).count();
  say("N5", "botao_continuar", botao);
  // Pelo contexto de requisicoes (mesmo cookie `_interaction`): o `fetch` da propria pagina e barrado
  // pela CSP dela (`default-src 'none'`), o que a rodada 1 mostrou e e bom sinal, mas nao e o que se mede aqui.
  const fin = await b.ctx.request.post(`${p.url()}/finish`, { maxRedirects: 0 });
  say("N5", "finish_com_o_cookie_do_navegador.status", fin.status());
  say("N5", "finish.location", fin.headers()["location"] ?? "(nenhum)");
  const conta = (await adminUsers()).includes("tid-9999");
  say("N5", "conta_criada", conta);
  exige(botao === 0 && !conta, "a negacao nao se manteve no Chrome");
  await b.ctx.close();
});

say("FIM", "contas_no_forgejo", (await adminUsers()).join(","));
await browser.close();
console.log(`TOTAL ${falhou ? "COM FALHA" : "SEM FALHA"}`);
process.exit(falhou ? 1 : 0);
