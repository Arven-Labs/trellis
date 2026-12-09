// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b-3): NAO MESCLAR. Vive so na branch mut/medicao-forgejo-logout.
// Chrome REAL (playwright-core, canal "chrome" do runner) entre o Forgejo 15 (http://localhost:3000) e a
// ponte (http://127.0.0.1:4000, CSP atual). Mede o LOGOUT: (L1) atributos dos cookies do Forgejo,
// (L2) se uma pagina de OUTRO site (http://127.0.0.1:4002) encerra a sessao do Forgejo por POST e por GET,
// com controle positivo (o mesmo POST feito de uma pagina do proprio Forgejo), (L3) o clique no controle
// de logout da pagina, (L4) o novo login depois do logout, com rotulo por passo para o timeout dizer qual.
// Verificador e QR FALSOS: nao mede o TruthID nem o relay. Saida `[cenario] chave=valor`, `RESULT ...`;
// codigo 1 se algum cenario nao chegou ao ponto medido.
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import type { BrowserContext, Page } from "playwright-core";

const FORGEJO = "http://localhost:3000";
const BRIDGE = "http://127.0.0.1:4000";
const OTHER = "http://127.0.0.1:4002";

const say = (c: string, k: string, v: unknown): void => console.log(`[${c}] ${k}=${String(v)}`);
const wait = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const deviceFor = (id: number): string => `0x${"0".repeat(36)}${id.toString(16).padStart(4, "0")}`;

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

// Cada passo diz se passou e quanto demorou; o timeout aponta o passo (a rodada anterior so dizia "goto").
async function step<T>(c: string, label: string, fn: () => Promise<T>): Promise<T> {
  const t = Date.now();
  try {
    const r = await fn();
    say(c, `passo.${label}`, `ok ${Date.now() - t}ms`);
    return r;
  } catch (e) {
    say(c, `passo.${label}`, `FALHOU em ${Date.now() - t}ms: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    throw e;
  }
}

async function alive(ctx: BrowserContext): Promise<boolean> {
  const r = await ctx.request.get(`${FORGEJO}/user/settings`, { maxRedirects: 0 });
  return r.status() === 200;
}

// Login pelo clique no link do Forgejo (navegacao entre sites), com a ponte pedindo o QR.
async function login(c: string, page: Page, id: number): Promise<string | undefined> {
  const T = 15_000;
  await step(c, "goto_login", () => page.goto(`${FORGEJO}/user/login`, { waitUntil: "domcontentloaded", timeout: T }));
  const link = page.locator('a[href$="/user/oauth2/trellis"]').first();
  await step(c, "link_visivel", () => link.waitFor({ state: "visible", timeout: T }));
  await step(c, "clique_no_link", () => link.click({ timeout: T }));
  await step(c, "chegou_na_tela_do_qr", () =>
    page.waitForURL((u) => u.href.startsWith(`${BRIDGE}/interaction/`), { timeout: T, waitUntil: "commit" }),
  );
  const nonce = await step(c, "le_o_nonce", async () => (await page.locator("#nonce").innerText({ timeout: T })).trim());
  say(c, "qr_pedido_de_novo", "sim (a tela do QR apareceu com um nonce)");
  say(c, "phone.status", await phone(nonce, id));
  await step(c, "clique_em_continuar", () => page.getByRole("button", { name: "Continuar" }).click({ timeout: T }));
  await step(c, "volta_ao_forgejo", () =>
    page.waitForURL((u) => u.host === "localhost:3000", { timeout: T, waitUntil: "commit" }),
  );
  const settings = await step(c, "settings", () =>
    page.goto(`${FORGEJO}/user/settings`, { waitUntil: "domcontentloaded", timeout: T }),
  );
  const who = /tid-\d+/.exec(await page.content())?.[0];
  say(c, "resultado", `settings ${settings?.status()} login=${who}`);
  return settings?.status() === 200 ? who : undefined;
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

// "Outro site": uma pagina em 127.0.0.1:4002 (host diferente do Forgejo) que dispara o logout.
const outro = createServer((req, res) => {
  res.setHeader("content-type", "text/html; charset=utf-8");
  if (req.url === "/post") {
    res.end(`<!doctype html><form id="f" method="post" action="${FORGEJO}/user/logout"></form><script>document.getElementById("f").submit()</script>`);
  } else if (req.url === "/get") {
    res.end(`<!doctype html><script>location.href="${FORGEJO}/user/logout"</script>`);
  } else {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise<void>((ok) => outro.listen(4002, "127.0.0.1", ok));

const browser = await chromium.launch({ channel: "chrome", headless: true });
console.log(`CHROME ${browser.version()}`);
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("pageerror", (e) => say("PAGINA", "pageerror", e.message.slice(0, 160)));

await cenario("L1 login e cookies do Forgejo", async () => {
  const who = await login("L1", page, 8010);
  exige(who === "tid-8010", `o login nao fechou (${who})`);
  for (const k of await ctx.cookies(FORGEJO)) {
    say("L1", "cookie_do_forgejo", `${k.name} sameSite=${k.sameSite} httpOnly=${k.httpOnly} secure=${k.secure} path=${k.path}`);
  }
});

await cenario("L2 logout provocado por outro site (POST) e controle positivo", async () => {
  say("L2", "sessao_viva_antes", await alive(ctx));
  const aba = await ctx.newPage();
  await aba.goto(`${OTHER}/post`, { waitUntil: "commit" }).catch((e: unknown) => say("L2", "aba_goto", String(e).split("\n")[0]));
  await wait(3000);
  const viva = await alive(ctx);
  say("L2", "aba_terminou_em", aba.url());
  say("L2", "sessao_viva_depois_do_POST_de_outro_site", viva);
  await aba.close();
  if (!viva) {
    say("L2", "ACHADO", "uma pagina de outro site encerrou a sessao do Forgejo por POST");
    await login("L2-relogin", page, 8010);
  }
  // Controle positivo: o mesmo POST, mas feito de uma pagina do proprio Forgejo (mesmo site, cookie enviado).
  await page.goto(`${FORGEJO}/user/settings`, { waitUntil: "domcontentloaded", timeout: 15_000 });
  await page.evaluate(
    `(() => { const f = document.createElement("form"); f.method = "post"; f.action = "/user/logout"; document.body.appendChild(f); f.submit(); })()`,
  );
  await wait(3000);
  const aposControle = await alive(ctx);
  say("L2", "controle_positivo_sessao_viva_depois_do_POST_do_proprio_forgejo", aposControle);
  exige(!aposControle, "o controle positivo nao encerrou a sessao: o 'continuou viva' acima nao distingue 'barrado' de 'nao chegou'");
});

await cenario("L4 novo login depois do logout (a ponte ainda tem sessao)", async () => {
  const who = await login("L4a", page, 8010);
  exige(who === "tid-8010", `o relogin nao fechou (${who})`);
});

await cenario("L2b logout provocado por outro site (GET de topo)", async () => {
  const aba = await ctx.newPage();
  await aba.goto(`${OTHER}/get`, { waitUntil: "commit" }).catch((e: unknown) => say("L2b", "aba_goto", String(e).split("\n")[0]));
  await wait(3000);
  const viva = await alive(ctx);
  say("L2b", "aba_terminou_em", aba.url());
  say("L2b", "sessao_viva_depois_do_GET_de_outro_site", viva);
  await aba.close();
  if (!viva) {
    say("L2b", "ACHADO", "uma navegacao de topo GET vinda de outro site encerrou a sessao do Forgejo");
    await login("L2b-relogin", page, 8010);
  }
});

await cenario("L3 clique no controle de logout da pagina", async () => {
  await page.goto(`${FORGEJO}/`, { waitUntil: "domcontentloaded", timeout: 15_000 });
  const alvos = page.locator('[href*="logout"], [data-url*="logout"], form[action*="logout"]');
  const n = await alvos.count();
  say("L3", "elementos_com_logout", n);
  exige(n > 0, "nenhum controle de logout na pagina");
  const primeiro = alvos.first();
  say("L3", "primeiro_elemento", `tag=${await primeiro.evaluate("(el) => el.tagName")} href=${await primeiro.getAttribute("href")} data-url=${await primeiro.getAttribute("data-url")} action=${await primeiro.getAttribute("action")}`);
  try {
    await primeiro.click({ timeout: 4000 });
    say("L3", "como_clicou", "clique normal (visivel)");
  } catch {
    await primeiro.dispatchEvent("click");
    say("L3", "como_clicou", "dispatchEvent (o menu nao foi aberto: nao e o clique do usuario)");
  }
  await wait(3000);
  const viva = await alive(ctx);
  say("L3", "sessao_viva_depois_do_clique", viva);
  exige(!viva, "o clique nao encerrou a sessao");
});

await cenario("L4 novo login depois do logout pelo clique", async () => {
  const who = await login("L4b", page, 8010);
  exige(who === "tid-8010", `o relogin nao fechou (${who})`);
});

await browser.close();
outro.close();
console.log(`TOTAL ${falhou ? "COM FALHA" : "SEM FALHA"}`);
process.exit(falhou ? 1 : 0);
