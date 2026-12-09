import { describe, expect, it } from "vitest";
import { Allowlist } from "../src/allowlist.js";

// 2^256 - 1 (78 dígitos): o maior identityId que o contrato (uint256) comporta.
const MAX_UINT256 = "115792089237316195423570985008687907853269984665640564039457584007913129639935";
const ACIMA = "115792089237316195423570985008687907853269984665640564039457584007913129639936";

describe("Allowlist: teto de uint256", () => {
  it("aceita 2^256-1 sem perder precisão", () => {
    const lista = Allowlist.parse([MAX_UINT256]);
    expect(lista.has(2n ** 256n - 1n)).toBe(true);
  });

  it("recusa na carga o que não cabe em uint256 (2^256, 79 dígitos e enorme)", () => {
    const aceitos: string[] = [];
    for (const entrada of [ACIMA, `1${"0".repeat(78)}`, `9${"9".repeat(500)}`]) {
      try {
        Allowlist.parse([entrada]);
        aceitos.push(`${entrada.length} dígitos`);
      } catch {
        // esperado
      }
    }
    expect(aceitos).toEqual([]);
  });
});
