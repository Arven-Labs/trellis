import type { BridgeConfig } from "./config.js";
import type { Challenge } from "./types.js";

// ESQUELETO da fatia 3a (falha por asserção).

// O que o celular lê do QR: { action, challenge, callbackUrl } (formato do `example/server.js` do SDK).
export function qrPayload(_config: BridgeConfig, _challenge: Challenge): string {
  return "";
}

// Fragmento HTML da tela de login: instrução e QR como SVG inline (sem imagem externa).
export function createLoginRenderer(_config: BridgeConfig): (challenge: Challenge) => string {
  return () => "";
}
