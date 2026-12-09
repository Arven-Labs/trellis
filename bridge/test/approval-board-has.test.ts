import { describe, expect, it } from "vitest";
import { ApprovalBoard } from "../src/approval-board.js";
import { FakeClock, TTL } from "./helpers.js";

function newBoard(maxEntries = 2) {
  const clock = new FakeClock();
  const board = new ApprovalBoard({ now: () => clock.now(), ttlMs: TTL, maxEntries });
  return { clock, board };
}

describe("ApprovalBoard.has: há aprovação do uid, sem consumi-la", () => {
  it("true depois de aprovar, e a aprovação continua lá (o consume ainda a devolve)", () => {
    const { board } = newBoard();
    expect(board.approve("uid-A", 7n)).toBe(true);
    expect(board.has("uid-A")).toBe(true);
    expect(board.has("uid-A")).toBe(true); // 2ª vez: não gastou
    expect(board.consume("uid-A")).toBe(7n);
  });

  it("false para uid desconhecido e para o uid de outra aprovação", () => {
    const { board } = newBoard();
    board.approve("uid-A", 7n);
    expect(board.has("uid-B")).toBe(false);
  });

  it("false depois de consumida (uso único)", () => {
    const { board } = newBoard();
    board.approve("uid-A", 7n);
    board.consume("uid-A");
    expect(board.has("uid-A")).toBe(false);
  });

  it("no instante exato do TTL ainda é true; 1 ms depois, false", () => {
    const { clock, board } = newBoard();
    board.approve("uid-A", 7n);
    clock.advance(TTL);
    expect(board.has("uid-A")).toBe(true);
    clock.advance(1);
    expect(board.has("uid-A")).toBe(false);
  });

  it("a leitura de uma aprovação expirada não afeta a de outro uid", () => {
    const { clock, board } = newBoard();
    board.approve("uid-A", 7n);
    clock.advance(TTL + 1);
    expect(board.has("uid-A")).toBe(false); // expirada, antes de qualquer approve apagá-la
    board.approve("uid-B", 8n);
    expect(board.has("uid-A")).toBe(false);
    expect(board.has("uid-B")).toBe(true);
    expect(board.consume("uid-B")).toBe(8n);
  });
});
