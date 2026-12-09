import type { IncomingMessage, ServerResponse } from "node:http";
import type Provider from "oidc-provider";
import { describe, expect, it } from "vitest";
import { ApprovalBoard } from "../src/approval-board.js";
import { ChallengeStore } from "../src/challenge-store.js";
import { DENIED_TEXT, createInteractionHandlers } from "../src/interaction.js";
import { validConfig } from "./config-helpers.js";
import { FakeClock, TTL } from "./helpers.js";

// Provedor falso: alcança ramos que o provedor real não deixa montar por HTTP (prompt
// `consent`; erro DEPOIS de enviar os cabeçalhos).
interface Chamadas {
  saves: number;
  finished: number;
  emitidos: number;
}

function montar(
  detalhes: { uid: string; prompt: { name: string }; params: Record<string, unknown> },
  depoisDeFinished?: (res: ServerResponse) => void,
) {
  const clock = new FakeClock();
  const board = new ApprovalBoard({ now: () => clock.now(), ttlMs: TTL, maxEntries: 10 });
  const store = new ChallengeStore({ now: () => clock.now(), ttlMs: TTL, maxEntries: 10 });
  const chamadas: Chamadas = { saves: 0, finished: 0, emitidos: 0 };
  class Grant {
    addOIDCScope(): void {}
    async save(): Promise<string> {
      chamadas.saves += 1;
      return "grant-1";
    }
  }
  const provider = {
    Grant,
    interactionDetails: async () => detalhes,
    interactionFinished: async (_req: unknown, res: ServerResponse) => {
      chamadas.finished += 1;
      depoisDeFinished?.(res);
    },
  } as unknown as Provider;
  const handlers = createInteractionHandlers({
    provider,
    config: validConfig(),
    store,
    board,
    issueChallenge: () => {
      chamadas.emitidos += 1; // conta antes de lançar: o `catch` da tela nega de qualquer jeito
      throw new Error("não deveria emitir");
    },
    renderLogin: () => "",
  });
  return { handlers, board, chamadas };
}

interface Resposta {
  statusCode: number;
  headersSent: boolean;
  headers: Record<string, string>;
  corpo: string;
  fins: number;
}

function falsaResposta(): { res: ServerResponse; estado: Resposta } {
  const estado: Resposta = { statusCode: 200, headersSent: false, headers: {}, corpo: "", fins: 0 };
  const res = {
    get statusCode() {
      return estado.statusCode;
    },
    set statusCode(v: number) {
      estado.statusCode = v;
    },
    get headersSent() {
      return estado.headersSent;
    },
    setHeader(nome: string, valor: string) {
      if (estado.headersSent) throw new Error("setHeader depois de enviar os cabeçalhos");
      estado.headers[nome.toLowerCase()] = valor;
    },
    end(corpo?: string) {
      estado.headersSent = true;
      estado.fins += 1;
      estado.corpo += corpo ?? "";
    },
  } as unknown as ServerResponse;
  return { res, estado };
}

const req = {} as IncomingMessage;
const LOGIN = { uid: "uid-A", prompt: { name: "login" }, params: { scope: "openid email" } };

describe("createInteractionHandlers com provedor falso", () => {
  it("prompt que não é `login` nega no finish e NÃO consome a aprovação (a checagem vem antes)", async () => {
    const { handlers, board, chamadas } = montar({ ...LOGIN, prompt: { name: "consent" } });
    board.approve("uid-A", 8010n);
    const { res, estado } = falsaResposta();
    await handlers.finish(req, res, "uid-A");
    expect(estado.statusCode).toBe(400);
    expect(estado.corpo).toContain(DENIED_TEXT);
    expect(estado.corpo).toContain('<a href="/interaction/uid-A">');
    expect(board.has("uid-A")).toBe(true);
    expect(chamadas).toEqual({ saves: 0, finished: 0, emitidos: 0 });
  });

  it("uid fora do formato (não passa pelo roteador) nega em texto puro: nada do uid vai para o HTML", async () => {
    const { handlers } = montar(LOGIN);
    const { res, estado } = falsaResposta();
    await handlers.finish(req, res, 'x"><script>alert(1)</script>');
    expect(estado.statusCode).toBe(400);
    expect(estado.headers["content-type"]).toMatch(/^text\/plain/);
    expect(estado.corpo).not.toContain("<a");
    expect(estado.corpo).not.toContain("<script");
  });

  // A tela NÃO ganhou o link de volta (a recusa dela segue em texto puro): não uniformizar.
  it("prompt que não é `login` nega também na tela, sem emitir desafio", async () => {
    const { handlers, chamadas } = montar({ ...LOGIN, prompt: { name: "consent" } });
    const { res, estado } = falsaResposta();
    await handlers.screen(req, res, "uid-A");
    expect(estado.statusCode).toBe(400);
    expect(estado.corpo.trim()).toBe(DENIED_TEXT);
    // Só a contagem prova a checagem: o `issueChallenge` falso lança e o `catch` nega igual.
    expect(chamadas.emitidos).toBe(0);
  });

  it("com tudo certo o caminho feliz chama Grant.save e interactionFinished uma vez", async () => {
    const { handlers, board, chamadas } = montar(LOGIN);
    board.approve("uid-A", 8010n);
    const { res } = falsaResposta();
    await handlers.finish(req, res, "uid-A");
    expect(chamadas).toEqual({ saves: 1, finished: 1, emitidos: 0 }); // premissa dos testes de recusa acima
    expect(board.has("uid-A")).toBe(false);
  });

  it("erro DEPOIS de enviar os cabeçalhos só encerra a resposta: não tenta setHeader nem sobrescreve o status", async () => {
    const { handlers, board } = montar(LOGIN, (res) => {
      res.statusCode = 303;
      res.end();
      throw new Error("falha depois do 303");
    });
    board.approve("uid-A", 8010n);
    const { res, estado } = falsaResposta();
    await handlers.finish(req, res, "uid-A");
    expect(estado.statusCode).toBe(303);
    expect(estado.fins).toBe(2); // o `end` do provedor e o do `deny`, sem lançar
    expect(estado.corpo).toBe("");
  });
});
