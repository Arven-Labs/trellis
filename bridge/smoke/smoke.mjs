// Smoke do `main.js` compilado (`npm run build` antes): sobe o processo de verdade e olha de fora.
// Só fala com 127.0.0.1 e só mata o filho que ele mesmo criou. A JWKS e os segredos são de teste,
// gerados na hora e nunca impressos; o script imprime só rótulos fixos e o 1º trecho do stderr.
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const bridgeDir = fileURLToPath(new URL("..", import.meta.url));
const SEGREDO = randomBytes(32).toString("hex");
const COOKIE = randomBytes(32).toString("hex");
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWK = privateKey.export({ format: "jwk" });
const JWKS = JSON.stringify({ keys: [{ ...JWK, kid: "smoke-1", use: "sig", alg: "RS256" }] });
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

// `trava` é o valor da variável da trava (ou undefined para não defini-la).
function envDe(porta, trava) {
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
  if (trava !== undefined) env["TRELLIS_POC_RELAY_ACCEPTED"] = trava;
  return env;
}

// Sobe `node dist/main.js` só com o env dado (nada herdado do runner). Mata o filho no prazo.
function sobe(env) {
  const filho = spawn(process.execPath, ["dist/main.js"], { cwd: bridgeDir, env });
  const r = { out: "", err: "", code: undefined, saiu: false, estourou: false };
  filho.stdout.on("data", (d) => (r.out += d));
  filho.stderr.on("data", (d) => (r.err += d));
  // `close` (não `exit`): só resolve depois de os dois streams terminarem de ser lidos.
  r.fim = new Promise((ok) =>
    filho.on("close", (code, sinal) => {
      r.code = code ?? sinal;
      r.saiu = true;
      ok();
    }),
  );
  const prazo = setTimeout(() => {
    r.estourou = true;
    filho.kill("SIGKILL");
  }, PRAZO_MS);
  r.fim.then(() => clearTimeout(prazo));
  // Se o pai morrer com o filho vivo (exceção não prevista), o filho não sobra.
  process.on("exit", () => filho.kill("SIGKILL"));
  r.mata = () => filho.kill("SIGTERM");
  return r;
}

async function ate(cond, ms) {
  const limite = Date.now() + ms;
  while (!cond() && Date.now() < limite) await new Promise((ok) => setTimeout(ok, 100));
  return cond();
}

const primeiraLinha = (s) => s.split("\n")[0].slice(0, 200);
// Distingue "saiu sozinho" de "travou e o prazo o matou" nas mensagens de falha.
const codigo = (r) => (r.estourou ? `prazo de ${PRAZO_MS} ms estourado (SIGKILL)` : String(r.code));
// O `oidc-provider` avisa no stderr antes de escutar (adaptador em memória): o erro do `listen`
// não é a 1ª linha, mas tem de ser uma linha inteira no formato da ponte.
const temLinha = (s, prefixo) => s.split("\n").some((l) => l.startsWith(prefixo));
const temStack = (s) => /\n\s+at /.test(s);
// Inclui o expoente privado `d` da chave RSA, que o filho recebe em TRELLIS_JWKS.
const vazouSegredo = (r) =>
  [r.out, r.err].some((s) => [SEGREDO, COOKIE, JWK.d].some((segredo) => s.includes(segredo)));

async function portaLivre() {
  const sonda = createServer();
  await new Promise((ok) => sonda.listen(0, "127.0.0.1", ok));
  const { port } = sonda.address();
  await new Promise((ok) => sonda.close(ok));
  return port;
}

// Sem o build, os casos abaixo falhariam por MODULE_NOT_FOUND e pareceriam falha do produto.
if (!existsSync(new URL("../dist/main.js", import.meta.url))) {
  console.log("FALHOU dist/main.js não existe: o passo Build falhou (ou não rodou) antes do Smoke");
  process.exit(1);
}

// 0. O `start` do package.json é o arquivo que os casos abaixo rodam.
const pacote = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
confere(
  "script start roda dist/main.js",
  pacote.scripts?.start === "node dist/main.js",
  "o script start não é `node dist/main.js`",
);

// 1. Sem a trava do relay (ausente ou com valor errado): recusa com a mensagem da trava, sem
//    stack e sem segredo.
for (const [rotulo, valor] of [
  ["sem a trava", undefined],
  ["trava com valor errado", "qualquer-coisa"],
  ["trava só com o prefixo do valor", TRAVA.slice(0, -1)],
]) {
  const r = sobe(envDe(await portaLivre(), valor));
  await r.fim;
  confere(
    `${rotulo}: sai com 1 e diz o nome da variável`,
    r.code === 1 && primeiraLinha(r.err).startsWith("ponte: TRELLIS_POC_RELAY_ACCEPTED"),
    `código ${codigo(r)}, stderr: ${primeiraLinha(r.err)}`,
  );
  confere(`${rotulo}: sem stack e sem segredo`, !temStack(r.err) && !vazouSegredo(r), "stack ou segredo");
}

// 2. Com a trava: avisa o relay, escuta, e responde a discovery com o issuer da configuração.
{
  const porta = await portaLivre();
  const r = sobe(envDe(porta, TRAVA));
  const base = `http://127.0.0.1:${porta}`;
  const subiu = await ate(() => r.out.includes(`ponte ouvindo em 127.0.0.1:${porta}`) || r.saiu, PRAZO_MS);
  // stdout e stderr são pipes separados: dá um instante para o AVISO chegar depois da linha de escuta.
  const avisou = await ate(
    () => r.err.includes("AVISO: relay de QR aceito só para prova de conceito") || r.saiu,
    2000,
  );
  confere(
    "com a trava: escuta e avisa o relay",
    subiu && avisou && !r.saiu && r.err.includes("AVISO: relay de QR aceito só para prova de conceito"),
    `saiu=${r.saiu} (${codigo(r)}), stdout: ${primeiraLinha(r.out)}, stderr: ${primeiraLinha(r.err)}`,
  );
  if (subiu && !r.saiu) {
    // Só em 127.0.0.1: com a ponte em 127.0.0.1:P o bind de 127.0.0.2:P ainda é possível; se ela
    // escutasse em 0.0.0.0 ou em `::`, daria EADDRINUSE (medido pelo revisor em Linux).
    const sonda = createServer();
    const erroSonda = await new Promise((ok) => {
      sonda.once("error", (e) => ok(e.code ?? e.name));
      sonda.listen(porta, "127.0.0.2", () => ok(undefined));
    });
    if (erroSonda === undefined) await new Promise((ok) => sonda.close(ok));
    confere(
      "com a trava: escuta só em 127.0.0.1 (127.0.0.2 na mesma porta está livre)",
      erroSonda === undefined,
      `bind de 127.0.0.2:${porta} deu ${erroSonda}`,
    );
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
  const r = sobe(envDe(porta, TRAVA));
  await r.fim;
  await new Promise((ok) => ocupante.close(ok));
  confere(
    "porta em uso: sai com 1 e o erro do listen no formato da ponte",
    r.code === 1 && temLinha(r.err, "ponte: listen EADDRINUSE"),
    `código ${codigo(r)}, sem linha "ponte: listen EADDRINUSE" no stderr`,
  );
  confere("porta em uso: sem stack e sem segredo", !temStack(r.err) && !vazouSegredo(r), "stack ou segredo");
}

if (falhas.length > 0) {
  console.log(`${falhas.length} caso(s) falharam`);
  process.exit(1);
}
console.log("smoke ok");
