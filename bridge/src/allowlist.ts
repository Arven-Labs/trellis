const CANONICAL_DECIMAL = /^[1-9][0-9]*$/;

export class Allowlist {
  private constructor(private readonly ids: ReadonlySet<bigint>) {}

  // Entradas em decimal canônico (sem zero à esquerda, sem sinal, sem "0").
  // Lança numa entrada mal formada: a lista não carrega pela metade.
  static parse(entries: readonly string[]): Allowlist {
    // Uma string seria iterada caractere a caractere ("123" viraria 1, 2 e 3).
    if (!Array.isArray(entries)) throw new Error("allowlist: precisa ser um array");
    const ids = new Set<bigint>();
    for (const entry of entries) {
      if (typeof entry !== "string" || !CANONICAL_DECIMAL.test(entry)) {
        throw new Error("allowlist: entrada fora do decimal canônico");
      }
      ids.add(BigInt(entry));
    }
    return new Allowlist(ids);
  }

  // Lista vazia nega tudo.
  has(identityId: bigint): boolean {
    return this.ids.size === 0 || this.ids.has(identityId);
  }
}
