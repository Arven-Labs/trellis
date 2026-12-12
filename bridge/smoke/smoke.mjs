// Smoke do `main.js` compilado (`npm run build` antes): sobe o processo de verdade e olha de fora.
// Só fala com 127.0.0.1 e só mata o filho que ele mesmo criou. A JWKS e os segredos são de teste,
// gerados na hora e nunca impressos; o script imprime só rótulos fixos e o 1º trecho do stderr.
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const bridgeDir = fileURLToPath(new URL("..", import.meta.url));
const SEGREDO = randomBytes(32).toString("hex");
const COOKIE = randomBytes(32).toString("hex");
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWKS = JSON.stringify({
  keys: [{ ...privateKey.export({ format: "jwk" }), kid: "smoke-1", use: "sig", alg: "RS256" }],
});
// Literal de propósito (como no teste da trava): vale o que o README documenta.
const TRAVA = "accept-qr-relay-poc-only";
const PRAZO_MS = 20_000;

const falhas = [];
function confere(nome, ok, motivo) {
  if (ok) console.log(`ok ${nome}`);
  else {
    console.log(`FALHOU ${nome}: ${motivo}`);
    falhas.push(nome);
  }
}

function envDe(porta, comTrava) {
  const base = `http://127.0.0.1:${porta}`;
  const env = {
    TRELLIS_ISSUER: base,
    TRELLIS_ORIGIN: base,
    TRELLIS_NETWORK: "base-sepolia",
    TRELLIS_CLIENT_ID: "forgejo",
    TRELLIS_CLIENT_SECRET: SEGREDO,
    TRELLIS_REDIRECT_URI: "https://forge.example.invalid/user/oauth2/trellis/callback",
    TRELLIS_JWKS: JWKS,
    TRELLIS_COOKIE_KEYS: COOKIE,
    TRELLIS_ALLOWLIST: "8010,9007199254740993",
    TRELLIS_EMAIL_DOMAIN: "truthid.invalid",
    TRELLIS_CHALLENGE_TTL_MS: "30000",
    TRELLIS_SESSION_TTL_S: "300",
    TRELLIS_INTERACTION_TTL_S: "600",
    TRELLIS_BEHIND_PROXY: "true",
    TRELLIS_PHONE_RATE_MAX: "30",
    TRELLIS_PHONE_RATE_WINDOW_MS: "60000",
    TRELLIS_PHONE_BODY_MAX_BYTES: "8192",
    TRELLIS_VERIFY_TIMEOUT_MS: "10000",
    TRELLIS_READ_TIMEOUT_MS: "12000",
    TRELLIS_HTTP_HEADERS_TIMEOUT_MS: "10000",
    TRELLIS_HTTP_REQUEST_TIMEOUT_MS: "30000",
    TRELLIS_HTTP_MAX_CONNECTIONS: "256",
    TRELLIS_LISTEN_HOST: "127.0.0.1",
    TRELLIS_LISTEN_PORT: String(porta),
  };
  if (comTrava) env["TRELLIS_POC_RELAY_ACCEPTED"] = TRAVA;
  return env;
}

// Sobe `node dist/main.js` só com o env dado (nada herdado do runner). Mata o filho no prazo.
function sobe(env) {
  const filho = spawn(process.execPath, ["dist/main.js"], { cwd: bridgeDir, env });
  const r = { out: "", err: "", code: undefined, saiu: false };
  filho.stdout.on("data", (d) => (r.out += d));
  filho.stderr.on("data", (d) => (r.err += d));
  r.fim = new Promise((ok) =>
    filho.on("exit", (code, sinal) => {
      r.code = code ?? sinal;
      r.saiu = true;
      ok();
    }),
  );
  const prazo = setTimeout(() => filho.kill("SIGKILL"), PRAZO_MS);
  r.fim.then(() => clearTimeout(prazo));
  r.mata = () => filho.kill("SIGTERM");
  return r;
}

async function ate(cond, ms) {
  const limite = Date.now() + ms;
  while (!cond() && Date.now() < limite) await new Promise((ok) => setTimeout(ok, 100));
  return cond();
}

const primeiraLinha = (s) => s.split("\n")[0].slice(0, 200);
// O `oidc-provider` avisa no stderr antes de escutar (adaptador em memória): o erro do `listen`
// não é a 1ª linha, mas tem de ser uma linha inteira no formato da ponte.
const temLinha = (s, prefixo) => s.split("\n").some((l) => l.startsWith(prefixo));
const temStack = (s) => /\n\s+at /.test(s);
const vazouSegredo = (r) => [r.out, r.err].some((s) => s.includes(SEGREDO) || s.includes(COOKIE));

async function portaLivre() {
  const sonda = createServer();
  await new Promise((ok) => sonda.listen(0, "127.0.0.1", ok));
  const { port } = sonda.address();
  await new Promise((ok) => sonda.close(ok));
  return port;
}

// 0. O `start` do package.json é o arquivo que os casos abaixo rodam.
const pacote = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
confere(
  "script start roda dist/main.js",
  pacote.scripts?.start === "node dist/main.js",
  "o script start não é `node dist/main.js`",
);

// 1. Sem a trava do relay: recusa com a mensagem da trava, sem stack e sem segredo.
{
  const r = sobe(envDe(await portaLivre(), false));
  await r.fim;
  confere(
    "sem a trava: sai com 1 e diz o nome da variável",
    r.code === 1 && primeiraLinha(r.err).startsWith("ponte: TRELLIS_POC_RELAY_ACCEPTED"),
    `código ${r.code}, stderr: ${primeiraLinha(r.err)}`,
  );
  confere("sem a trava: sem stack e sem segredo", !temStack(r.err) && !vazouSegredo(r), "stack ou segredo");
}

// 2. Com a trava: avisa o relay, escuta, e responde a discovery com o issuer da configuração.
{
  const porta = await portaLivre();
  const r = sobe(envDe(porta, true));
  const base = `http://127.0.0.1:${porta}`;
  const subiu = await ate(() => r.out.includes(`ponte ouvindo em 127.0.0.1:${porta}`) || r.saiu, PRAZO_MS);
  confere(
    "com a trava: escuta e avisa o relay",
    subiu && !r.saiu && r.err.includes("AVISO") && r.err.includes("relay"),
    `saiu=${r.saiu}, stdout: ${primeiraLinha(r.out)}, stderr: ${primeiraLinha(r.err)}`,
  );
  if (subiu && !r.saiu) {
    try {
      const resp = await fetch(`${base}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(5000),
      });
      const corpo = await resp.json();
      confere(
        "com a trava: discovery 200 com o issuer da configuração",
        resp.status === 200 && corpo.issuer === base,
        `status ${resp.status}`,
      );
    } catch (e) {
      confere("com a trava: discovery 200 com o issuer da configuração", false, e.name);
    }
  }
  confere("com a trava: sem segredo na saída", !vazouSegredo(r), "segredo na saída");
  r.mata();
  await r.fim;
}

// 3. Porta em uso (segurada por um servidor de verdade): erro do listen no formato `ponte: ...`.
{
  const ocupante = createServer();
  await new Promise((ok) => ocupante.listen(0, "127.0.0.1", ok));
  const porta = ocupante.address().port;
  const r = sobe(envDe(porta, true));
  await r.fim;
  await new Promise((ok) => ocupante.close(ok));
  confere(
    "porta em uso: sai com 1 e o erro do listen no formato da ponte",
    r.code === 1 && temLinha(r.err, "ponte: listen EADDRINUSE"),
    `código ${r.code}, sem linha "ponte: listen EADDRINUSE" no stderr`,
  );
  confere("porta em uso: sem stack e sem segredo", !temStack(r.err) && !vazouSegredo(r), "stack ou segredo");
}

if (falhas.length > 0) {
  console.log(`${falhas.length} caso(s) falharam`);
  process.exit(1);
}
console.log("smoke ok");
