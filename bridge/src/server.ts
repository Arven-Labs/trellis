import { createServer } from "node:http";
import type { Server } from "node:http";
import type Provider from "oidc-provider";
import { ApprovalBoard } from "./approval-board.js";
import { ChallengeStore } from "./challenge-store.js";
import type { BridgeConfig } from "./config.js";
import { createProvider } from "./provider.js";
import type { Challenge, Clock, Verifier } from "./types.js";

export interface BridgeDeps {
  verifier: Verifier;
  // Emite o desafio de uma interação (a fatia 3 liga o SDK). Injetado: sem dependência nova.
  issueChallenge(uid: string): Challenge;
  // Fragmento HTML do QR dentro da página de login (a fatia 3 liga a biblioteca de QR).
  renderLogin(challenge: Challenge): string;
  // Relógio dos TTLs e da janela do limitador; o padrão é o monotônico.
  clock?: Clock;
}

export interface Bridge {
  server: Server;
  provider: Provider;
  store: ChallengeStore;
  board: ApprovalBoard;
}

// ESQUELETO: compila e responde 501 a tudo; a implementação vem depois dos testes.
export function createBridge(config: BridgeConfig, deps: BridgeDeps): Bridge {
  void deps;
  const provider = createProvider(config);
  const store = new ChallengeStore({
    now: () => 0,
    ttlMs: config.challengeTtlMs,
    maxEntries: 10,
  });
  const board = new ApprovalBoard({
    now: () => 0,
    ttlMs: config.challengeTtlMs,
    maxEntries: 10,
  });
  const server = createServer((_req, res) => {
    res.statusCode = 501;
    res.end();
  });
  return { server, provider, store, board };
}
