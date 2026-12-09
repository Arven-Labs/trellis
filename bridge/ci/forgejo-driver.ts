// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b): NAO MESCLAR. Vive so na branch mut/medicao-forgejo-ponte.
// Faz o que o NAVEGADOR faria entre o Forgejo 15 e a ponte, so com `fetch` (sem navegador):
// o jar abaixo reenvia todo cookie do host e NAO aplica Path, SameSite, Secure nem CSP.
// Por isso prova o protocolo (redirecionamentos, cookie da interacao, `code`), nao o Chrome.
// Saida: linhas rotuladas `[cenario] chave=valor` e `RESULT cenario OK|FALHOU`.
// Sai com codigo 1 se algum cenario nao chegou ao ponto medido (job verde nao prova medicao).

const FORGEJO = "http://localhost:3000";
const BRIDGE = `http://localhost:${need("BRIDGE_PORT")}`;
const CALLBACK = need("BRIDGE_REDIRECT_URI");
const ADMIN_AUTH = `Basic ${Buffer.from(`adm:${need("ADMIN_PW")}`).toString("base64")}`;

function need(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`falta a variavel ${name}`);
  return value;
}

class Jar {
  private cookies = new Map<string, Map<string, string>>();
  header(url: string): string | undefined {
    const jar = this.cookies.get(new URL(url).host);
    if (jar === undefined || jar.size === 0) return undefined;
    return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  store(url: string, res: Response): void {
    const host = new URL(url).host;
    const jar = this.cookies.get(host) ?? new Map<string, string>();
    for (const raw of res.headers.getSetCookie()) {
      const [pair = ""] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(raw)) jar.delete(name);
      else jar.set(name, value);
    }
    this.cookies.set(host, jar);
  }
}

interface Hop {
  status: number;
  location: string | undefined;
  body: string;
}

async function hop(jar: Jar, url: string, init: RequestInit = {}): Promise<Hop> {
  const headers = new Headers(init.headers);
  const cookie = jar.header(url);
  if (cookie !== undefined) headers.set("cookie", cookie);
  const res = await fetch(url, { ...init, headers, redirect: "manual" });
  jar.store(url, res);
  const location = res.headers.get("location") ?? undefined;
  const text = await res.text();
  return { status: res.status, location, body: text };
}

const abs = (base: string, loc: string): string => (loc.startsWith("http") ? loc : `${base}${loc}`);
const say = (cenario: string, chave: string, valor: unknown): void =>
  console.log(`[${cenario}] ${chave}=${String(valor)}`);

const deviceFor = (id: number): string => `0x${"0".repeat(36)}${id.toString(16).padStart(4, "0")}`;

interface Users {
  login: string;
  email: string;
  is_admin: boolean;
  login_name: string;
}
async function users(): Promise<Users[]> {
  const res = await fetch(`${FORGEJO}/api/v1/admin/users?limit=50`, {
    headers: { authorization: ADMIN_AUTH },
  });
  return (await res.json()) as Users[];
}

// Passo 1 e 2: o Forgejo manda ao /auth da ponte; devolve a URL dele e a da interacao.
async function startLogin(
  cenario: string,
  forgejo: Jar,
  bridge: Jar,
): Promise<{ authUrl: URL; interaction: string }> {
  const first = await hop(forgejo, `${FORGEJO}/user/oauth2/trellis`);
  if (first.location === undefined) throw new Error(`o Forgejo nao redirecionou (${first.status})`);
  const authUrl = new URL(first.location);
  say(cenario, "auth.host", authUrl.host);
  let next: string | undefined = authUrl.toString();
  for (let i = 0; i < 6 && next !== undefined; i += 1) {
    const r = await hop(bridge, next);
    if (r.location !== undefined && abs(BRIDGE, r.location).startsWith(`${BRIDGE}/interaction/`)) {
      return { authUrl, interaction: abs(BRIDGE, r.location) };
    }
    next = r.location === undefined ? undefined : abs(BRIDGE, r.location);
  }
  throw new Error("o /auth nao terminou em /interaction/<uid>");
}

async function readNonce(bridge: Jar, interaction: string): Promise<string> {
  const page = await hop(bridge, interaction);
  const nonce = /<p id="nonce">([0-9a-f-]{36})<\/p>/.exec(page.body)?.[1];
  if (page.status !== 200 || nonce === undefined) {
    throw new Error(`a tela de login nao trouxe o nonce (HTTP ${page.status})`);
  }
  return nonce;
}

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

// Passo final: finish -> segue os redirecionamentos (e o formulario auto-enviado da troca de
// conta) ate o redirect_uri do Forgejo; devolve a URL do callback com o `code`.
async function finishToCallback(cenario: string, bridge: Jar, interaction: string): Promise<string> {
  const fin = await hop(bridge, `${interaction}/finish`, { method: "POST" });
  say(cenario, "finish.status", fin.status);
  let next: { url: string; form?: URLSearchParams } | undefined =
    fin.location === undefined ? undefined : { url: abs(BRIDGE, fin.location) };
  for (let i = 0; i < 8 && next !== undefined; i += 1) {
    if (next.url.startsWith(CALLBACK)) return next.url;
    const r: Hop = await hop(
      bridge,
      next.url,
      next.form === undefined
        ? {}
        : {
            method: "POST",
            body: next.form.toString(),
            headers: { "content-type": "application/x-www-form-urlencoded" },
          },
    );
    say(cenario, `hop${i}`, `${next.form === undefined ? "GET" : "POST"} ${new URL(next.url).pathname} -> ${r.status}`);
    if (r.location !== undefined) {
      next = { url: abs(BRIDGE, r.location) };
      continue;
    }
    const action = /<form[^>]*action="([^"]+)"/.exec(r.body)?.[1];
    if (action === undefined) break;
    const form = new URLSearchParams();
    for (const m of r.body.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) {
      form.set(m[1] ?? "", m[2] ?? "");
    }
    next = { url: action.replace(/&amp;/g, "&"), form };
  }
  throw new Error("nao chegou ao redirect_uri do Forgejo");
}

async function logged(forgejo: Jar): Promise<{ settings: number; login: string | undefined }> {
  // A API nao aceitou o cookie de sessao (rodada 1: `login` voltou vazio); o nome vem do HTML
  // da propria pagina logada: o 1o `tid-<n>` dela e o do usuario da sessao.
  const settings = await hop(forgejo, `${FORGEJO}/user/settings`);
  const login = settings.status === 200 ? /tid-\d+/.exec(settings.body)?.[0] : undefined;
  return { settings: settings.status, login };
}

// Login completo pelo caminho do usuario. `espera` e o login que o Forgejo deve ter no fim.
async function fullLogin(
  cenario: string,
  forgejo: Jar,
  bridge: Jar,
  id: number,
): Promise<{ authUrl: URL; login: string | undefined; settings: number }> {
  const { authUrl, interaction } = await startLogin(cenario, forgejo, bridge);
  const nonce = await readNonce(bridge, interaction);
  say(cenario, "phone.status", await phone(nonce, id));
  const cb = await finishToCallback(cenario, bridge, interaction);
  const back = await hop(forgejo, cb);
  say(cenario, "callback.status", `${back.status} ${back.location ?? ""}`.trim());
  const state = await logged(forgejo);
  say(cenario, "settings.status", state.settings);
  say(cenario, "sessao.login", state.login);
  return { authUrl, ...state };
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

const bridgeJar = new Jar(); // a sessao da ponte atravessa S1, S4 e S6 de proposito
const forgejoJar = new Jar();

await cenario("S1 feliz (8010)", async () => {
  const r = await fullLogin("S1", forgejoJar, bridgeJar, 8010);
  // S2 e S3 saem do /auth que o Forgejo montou, nao de uma entrada nossa (impresso antes de afirmar).
  for (const k of ["client_id", "response_type", "scope", "code_challenge", "code_challenge_method"]) {
    say("S2/S3", `forgejo.auth.${k}`, r.authUrl.searchParams.get(k) ?? "(ausente)");
  }
  const u = (await users()).find((x) => x.login === "tid-8010");
  say("S1", "conta", JSON.stringify(u));
  exige(r.settings === 200 && r.login === "tid-8010", `sessao inesperada: ${r.settings} ${r.login}`);
  exige(u !== undefined && !u.is_admin, "conta ausente ou admin");
});

await cenario("S2/S3 sondas diretas no /auth", async () => {
  const base = `${BRIDGE}/auth?client_id=forgejo&response_type=code&redirect_uri=${encodeURIComponent(CALLBACK)}&state=x`;
  for (const [nome, scope] of [
    ["openid", "openid"],
    ["offline_access", "openid offline_access"],
  ] as const) {
    const r = await hop(new Jar(), `${base}&scope=${encodeURIComponent(scope)}`);
    say("S2/S3", `sonda.${nome}`, `${r.status} ${r.location === undefined ? "" : new URL(abs(BRIDGE, r.location)).pathname + new URL(abs(BRIDGE, r.location)).search.slice(0, 120)}`.trim());
  }
});

await cenario("S4 logout no Forgejo e novo login", async () => {
  const out = await hop(forgejoJar, `${FORGEJO}/user/logout`, { method: "POST" });
  say("S4", "logout.status", `${out.status} ${out.location ?? ""}`.trim());
  const apos = await logged(forgejoJar);
  say("S4", "sessao.depois", `${apos.settings} ${apos.login}`);
  exige(apos.settings !== 200, "o Forgejo ainda tem sessao depois do logout");
  // A sessao da ponte (bridgeJar) segue viva: o QR e pedido de novo (always_qr)?
  const { interaction } = await startLogin("S4", forgejoJar, bridgeJar);
  const nonce = await readNonce(bridgeJar, interaction);
  say("S4", "pede_qr_de_novo", "sim");
  say("S4", "phone.status", await phone(nonce, 8010));
  const cb = await finishToCallback("S4", bridgeJar, interaction);
  const back = await hop(forgejoJar, cb);
  say("S4", "callback.status", back.status);
  const state = await logged(forgejoJar);
  exige(state.settings === 200 && state.login === "tid-8010", `relogin: ${state.settings} ${state.login}`);
});

await cenario("S5 fora da allowlist (9999), controle negativo do S1", async () => {
  const f = new Jar();
  const b = new Jar();
  const { interaction } = await startLogin("S5", f, b);
  const nonce = await readNonce(b, interaction);
  const status = await phone(nonce, 9999);
  say("S5", "phone.status", status);
  const fin = await hop(b, `${interaction}/finish`, { method: "POST" });
  say("S5", "finish.status", `${fin.status} location=${fin.location ?? "(nenhum)"}`);
  const conta = (await users()).some((x) => x.login === "tid-9999");
  say("S5", "conta_criada", conta);
  exige(status === 400 && fin.status === 400 && fin.location === undefined && !conta, "a negacao nao se manteve");
});

await cenario("S6 outra identidade da lista com a sessao da ponte viva (8011)", async () => {
  const f = new Jar();
  const r = await fullLogin("S6", f, bridgeJar, 8011);
  exige(r.settings === 200 && r.login === "tid-8011", `entrou como ${r.login} (HTTP ${r.settings})`);
});

say("FIM", "contas_no_forgejo", JSON.stringify(await users()));
console.log(`TOTAL ${falhou ? "COM FALHA" : "SEM FALHA"}`);
process.exit(falhou ? 1 : 0);
