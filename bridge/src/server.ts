import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type Provider from "oidc-provider";
import { ApprovalBoard } from "./approval-board.js";
import { monotonicClock } from "./clock.js";
import { ChallengeStore } from "./challenge-store.js";
import type { BridgeConfig } from "./config.js";
import { createInteractionHandlers } from "./interaction.js";
import { createPhoneHandler } from "./phone-endpoint.js";
import { createProvider } from "./provider.js";
import { RateLimiter } from "./rate-limit.js";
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

// Teto de desafios e de aprovações em memória (palpite, não medido). NÃO é o limite
// efetivo: o adaptador em memória do `oidc-provider` é um LRU de 1.000 entradas
// (Interaction, Session, Grant e Code juntos), e `/auth` não tem limite de taxa; 1.000
// autorizações expulsam interações legítimas bem antes deste teto (limite aberto, ADR 0006).
const MAX_PENDING = 10_000;

const INTERACTION = /^\/interaction\/([A-Za-z0-9_-]{1,128})$/;
const FINISH = /^\/interaction\/([A-Za-z0-9_-]{1,128})\/finish$/;

function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.statusCode = 405;
  res.setHeader("Allow", allow);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

function pathOf(req: IncomingMessage): string | undefined {
  try {
    return new URL(req.url ?? "/", "http://ponte.invalid").pathname;
  } catch {
    return undefined;
  }
}

export function createBridge(config: BridgeConfig, deps: BridgeDeps): Bridge {
  const clock = deps.clock ?? { now: () => Date.now() + monotonicClock().now() * 0 };
  const now = () => clock.now();
  const provider = createProvider(config);
  const store = new ChallengeStore({
    now,
    ttlMs: config.challengeTtlMs,
    maxEntries: MAX_PENDING,
  });
  const board = new ApprovalBoard({ now, ttlMs: config.challengeTtlMs, maxEntries: MAX_PENDING });
  const limiter = new RateLimiter({
    now,
    max: config.phoneRateMax,
    windowMs: config.phoneRateWindowMs,
  });
  const phone = createPhoneHandler({
    phone: {
      store,
      verifier: deps.verifier,
      allowlist: config.allowlist,
      board,
      ttlMs: config.challengeTtlMs,
      verifyTimeoutMs: config.verifyTimeoutMs,
    },
    limiter,
    maxBodyBytes: config.phoneBodyMaxBytes,
    readTimeoutMs: config.readTimeoutMs,
  });
  const interaction = createInteractionHandlers({
    provider,
    config,
    store,
    board,
    issueChallenge: (uid) => deps.issueChallenge(uid),
    renderLogin: (challenge) => deps.renderLogin(challenge),
  });
  const fallback = provider.callback();

  const server = createServer((req, res) => {
    const path = pathOf(req);
    if (path === "/phone") {
      void phone(req, res);
      return;
    }
    const screen = path === undefined ? null : INTERACTION.exec(path);
    if (screen !== null) {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      void interaction.screen(req, res, screen[1] ?? "");
      return;
    }
    const finish = path === undefined ? null : FINISH.exec(path);
    if (finish !== null) {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      void interaction.finish(req, res, finish[1] ?? "");
      return;
    }
    fallback(req, res);
  });
  server.headersTimeout = config.httpHeadersTimeoutMs;
  server.requestTimeout = config.httpRequestTimeoutMs;
  server.maxConnections = config.httpMaxConnections;
  return { server, provider, store, board };
}
