// `NaN`, 0, negativo ou Infinity em TTL ou teto desligariam o limite sem erro
// (`5 >= NaN` e `5 > NaN` são false), e o erro comum de configuração
// (`Number(process.env.X)` com a variável ausente) produz exatamente `NaN`.
// Um valor seguro gigante (30e12 ms, ~950 anos) também desliga o limite na
// prática (erro de zeros ou de unidade), então há um teto superior.
export const MAX_TTL_MS = 3_600_000; // 1 hora
export const MAX_ENTRIES = 100_000;
// Teto dos prazos do endpoint do celular (leitura do corpo e verificador): uma conexão
// lenta ou um RPC pendurado seguram socket e memória por até esse tempo.
export const MAX_PHONE_TIMEOUT_MS = 60_000;
// Teto do `requestTimeout` do servidor HTTP: o padrão do Node (300 s).
export const MAX_HTTP_REQUEST_TIMEOUT_MS = 300_000;
// Teto do corpo do POST do celular: o corpo válido tem ~450 bytes.
export const MAX_BODY_BYTES_LIMIT = 65_536;

export function isPositiveSafeInteger(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= max;
}

export function assertPositiveSafeInteger(name: string, value: unknown, max: number): void {
  if (!isPositiveSafeInteger(value, max)) {
    throw new Error(`${name}: precisa ser um inteiro positivo de no máximo ${max}`);
  }
}
