// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b-2): NAO MESCLAR. Vive so na branch mut/medicao-forgejo-navegador.
// Sobe a ponte REAL (createBridge) com verificador FALSO e QR FALSO, para um Chrome real e o Forgejo 15
// conversarem com ela. Nao mede o TruthID nem o relay: o verificador aprova qualquer POST valido no formato,
// e a identidade vem dos 4 ultimos digitos hex do deviceAddress. A allowlist (8010, 8011) continua valendo.
// Variaveis: BRIDGE_HOST (padrao localhost), BRIDGE_PORT, BRIDGE_CLIENT_SECRET, BRIDGE_REDIRECT_URI e
// BRIDGE_FORM_ACTION=1 (acrescenta `form-action 'self'` a TODA CSP, so para o controle da lacuna: o
// codigo de producao em bridge/src nao muda).
import { randomUUID } from "node:crypto";
import { createBridge } from "../src/server.js";
import { JWKS, COOKIE_KEY, validEnv } from "../test/config-helpers.js";
import { loadConfig } from "../src/config.js";

function need(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    console.error(`FALTA a variavel ${name}`);
    process.exit(2);
  }
  return value;
}

const port = Number(need("BRIDGE_PORT"));
const host = process.env["BRIDGE_HOST"] ?? "localhost";
const issuer = `http://${host}:${port}`;
const formAction = process.env["BRIDGE_FORM_ACTION"] === "1";
const config = loadConfig(
  validEnv({
    TRELLIS_ISSUER: issuer,
    TRELLIS_ORIGIN: issuer,
    TRELLIS_CLIENT_ID: "forgejo",
    TRELLIS_CLIENT_SECRET: need("BRIDGE_CLIENT_SECRET"),
    TRELLIS_REDIRECT_URI: need("BRIDGE_REDIRECT_URI"),
    TRELLIS_JWKS: JSON.stringify(JWKS),
    TRELLIS_COOKIE_KEYS: COOKIE_KEY,
    TRELLIS_ALLOWLIST: "8010,8011",
    // http local sem proxy: a condicao do ambiente, dita no titulo da medicao.
    TRELLIS_BEHIND_PROXY: "false",
  }),
);

const bridge = createBridge(config, {
  verifier: {
    verify: async ({ response }) => {
      const hex = response.deviceAddress.slice(-4);
      return { valid: true, identityId: BigInt(parseInt(hex, 16)), deviceAddress: response.deviceAddress };
    },
  },
  issueChallenge: () => ({ type: "challenge", nonce: randomUUID(), issuedAt: Date.now(), origin: issuer }),
  // QR falso: so o nonce, num elemento que o driver le.
  renderLogin: (challenge) => `<p id="nonce">${challenge.nonce}</p>`,
});

if (formAction) {
  bridge.server.prependListener("request", (_req, res) => {
    const original = res.setHeader.bind(res);
    res.setHeader = ((name: string, value: number | string | readonly string[]) =>
      original(
        name,
        name.toLowerCase() === "content-security-policy" ? `${String(value)}; form-action 'self'` : value,
      )) as typeof res.setHeader;
  });
}

bridge.server.listen(port, "127.0.0.1", () => {
  console.log(`ponte no ar: ${issuer} form-action-self=${formAction}`);
});
