// MEDICAO DESCARTAVEL (trellis, P-06, fatia 3b): NAO MESCLAR. Vive so na branch mut/medicao-forgejo-ponte.
// Sobe a ponte REAL (createBridge) com verificador FALSO e QR FALSO, para o Forgejo 15 conversar com ela.
// Nao mede o TruthID nem o relay: o verificador aprova qualquer POST valido no formato, e a
// identidade vem dos 4 ultimos digitos hex do deviceAddress (0x...<hex do identityId>).
// A allowlist (8010, 8011) ainda vale: o 9999 e negado pela ponte, nao pelo verificador.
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
const issuer = `http://localhost:${port}`;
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
  // QR falso: so o nonce, num elemento que o roteiro le com grep.
  renderLogin: (challenge) => `<p id="nonce">${challenge.nonce}</p>`,
});

bridge.server.listen(port, "127.0.0.1", () => {
  console.log(`ponte no ar: ${issuer}`);
});
