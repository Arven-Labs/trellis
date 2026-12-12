import qrcode from "qrcode-generator";
import type { BridgeConfig } from "./config.js";
import type { Challenge } from "./types.js";

// O que o celular lê do QR: { action, challenge, callbackUrl } (formato do `example/server.js`
// do SDK). O `callbackUrl` vem da configuração, nunca do desafio.
export function qrPayload(config: BridgeConfig, challenge: Challenge): string {
  return JSON.stringify({
    action: "truthid-authx",
    challenge,
    callbackUrl: `${config.origin}/phone`,
  });
}

// Fragmento HTML da tela de login: instrução e QR como SVG inline. Nada do desafio vira
// texto do HTML (só módulos do QR), e a CSP `default-src 'none'` da tela segue valendo.
export function createLoginRenderer(config: BridgeConfig): (challenge: Challenge) => string {
  return (challenge) => {
    const qr = qrcode(0, "M");
    qr.addData(qrPayload(config, challenge));
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
    return `<p>Escaneie o QR com o app TruthID.</p>${svg}`;
  };
}
