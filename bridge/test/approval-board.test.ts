import { describe, expect, it } from "vitest";
import { ApprovalBoard } from "../src/approval-board.js";
import { FakeClock, TTL } from "./helpers.js";

function newBoard(maxEntries = 2) {
  const clock = new FakeClock();
  const board = new ApprovalBoard({ now: () => clock.now(), ttlMs: TTL, maxEntries });
  return { clock, board };
}

describe("ApprovalBoard: limpeza (teto)", () => {
  it("no instante exato do TTL a aprovação ainda ocupa a vaga (a limpeza não a apaga)", () => {
    const { clock, board } = newBoard(1);
    board.approve("uid-A", 7n);
    clock.advance(TTL);
    expect(board.approve("uid-B", 8n)).toBe(false);
    expect(board.consume("uid-A")).toBe(7n);
  });
});

describe("ApprovalBoard: configuração numérica (fail-closed)", () => {
  const invalidos = [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];

  it("recusa na construção ttlMs ou maxEntries que não seja inteiro seguro positivo", () => {
    const clock = new FakeClock();
    expect(() => new ApprovalBoard({ now: () => clock.now(), ttlMs: TTL, maxEntries: 1 })).not.toThrow();
    const aceitos: string[] = [];
    for (const v of invalidos) {
      for (const campo of ["ttlMs", "maxEntries"] as const) {
        const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 3, [campo]: v };
        try {
          new ApprovalBoard(opts);
          aceitos.push(`${campo}=${String(v)}`);
        } catch {
          // esperado
        }
      }
    }
    expect(aceitos).toEqual([]);
  });

  it("recusa acima do teto superior (3.600.000 ms e 100.000 entradas) e aceita no limite", () => {
    const clock = new FakeClock();
    const novo = (ttlMs: number, maxEntries: number) =>
      new ApprovalBoard({ now: () => clock.now(), ttlMs, maxEntries });
    expect(() => novo(3_600_000, 100_000)).not.toThrow();
    expect(() => novo(3_600_001, 3)).toThrow();
    expect(() => novo(30_000, 100_001)).toThrow();
  });

  it("a validação vale para sempre: mudar as opções depois de construir não desliga o TTL", () => {
    const clock = new FakeClock();
    const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 3 };
    const board = new ApprovalBoard(opts);
    opts.ttlMs = Number.NaN;
    board.approve("uid-A", 7n);
    clock.advance(TTL + 1);
    expect(board.consume("uid-A")).toBeUndefined();
  });

  it("a validação vale para sempre: mudar as opções depois de construir não desliga o teto", () => {
    const clock = new FakeClock();
    const opts = { now: () => clock.now(), ttlMs: TTL, maxEntries: 1 };
    const board = new ApprovalBoard(opts);
    opts.maxEntries = Number.NaN;
    expect(board.approve("uid-A", 7n)).toBe(true);
    expect(board.approve("uid-B", 8n)).toBe(false);
  });
});

describe("ApprovalBoard", () => {
  it("devolve a identidade aprovada para a interação", () => {
    const { board } = newBoard();
    expect(board.approve("uid-A", 7n)).toBe(true);
    expect(board.consume("uid-A")).toBe(7n);
  });

  it("é de uso único", () => {
    const { board } = newBoard();
    board.approve("uid-A", 7n);
    expect(board.consume("uid-A")).toBe(7n);
    expect(board.consume("uid-A")).toBeUndefined();
  });

  it("outra interação não consome a aprovação alheia", () => {
    const { board } = newBoard();
    board.approve("uid-A", 7n);
    expect(board.consume("uid-B")).toBeUndefined();
    expect(board.consume("uid-A")).toBe(7n);
  });

  it("a primeira aprovação da interação vale; uma segunda não troca a identidade", () => {
    const { board } = newBoard();
    expect(board.approve("uid-A", 7n)).toBe(true);
    expect(board.approve("uid-A", 8n)).toBe(false);
    expect(board.consume("uid-A")).toBe(7n);
  });

  it("vale até o TTL exato e expira um milissegundo depois", () => {
    const a = newBoard();
    a.board.approve("uid-A", 7n);
    a.clock.advance(TTL);
    expect(a.board.consume("uid-A")).toBe(7n);

    const b = newBoard();
    b.board.approve("uid-A", 7n);
    b.clock.advance(TTL + 1);
    expect(b.board.consume("uid-A")).toBeUndefined();
  });

  it("recusa aprovar além do teto, e entradas expiradas liberam espaço", () => {
    const { clock, board } = newBoard(2);
    expect(board.approve("uid-A", 7n)).toBe(true);
    expect(board.approve("uid-B", 8n)).toBe(true);
    expect(board.approve("uid-C", 9n)).toBe(false);
    expect(board.consume("uid-C")).toBeUndefined();
    clock.advance(TTL + 1);
    expect(board.approve("uid-C", 9n)).toBe(true);
  });
});
