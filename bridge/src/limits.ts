// `NaN`, 0, negativo ou Infinity em TTL ou teto desligariam o limite sem erro
// (`5 >= NaN` e `5 > NaN` são false), e o erro comum de configuração
// (`Number(process.env.X)` com a variável ausente) produz exatamente `NaN`.
export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function assertPositiveSafeInteger(name: string, value: unknown): void {
  if (!isPositiveSafeInteger(value)) {
    throw new Error(`${name}: precisa ser um inteiro seguro positivo`);
  }
}
