// ESQUELETO: compila e falha por asserção. A implementação vem depois dos testes.
export class Allowlist {
  private constructor() {}

  // Entradas em decimal canônico (sem zero à esquerda, sem sinal, sem "0").
  // Lança numa entrada mal formada: a lista não carrega pela metade.
  static parse(_entries: readonly string[]): Allowlist {
    return new Allowlist();
  }

  // Lista vazia nega tudo.
  has(_identityId: bigint): boolean {
    return false;
  }
}
