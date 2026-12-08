import type { Clock } from "./types.js";

export interface ApprovalBoardOptions extends Clock {
  ttlMs: number;
  maxEntries: number;
}

// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export class ApprovalBoard {
  constructor(_options: ApprovalBoardOptions) {}

  // Marca "uid aprovado com identityId". Devolve false se o teto foi atingido.
  approve(_uid: string, _identityId: bigint): boolean {
    return false;
  }

  // Uso único: devolve a identidade e apaga. Expirada ou ausente: undefined.
  consume(_uid: string): bigint | undefined {
    return undefined;
  }
}
