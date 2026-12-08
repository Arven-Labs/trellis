import { describe, expect, it } from "vitest";
import { Allowlist } from "../src/allowlist.js";

describe("Allowlist", () => {
  it("aceita só as identidades da lista", () => {
    const lista = Allowlist.parse(["7", "12"]);
    expect([lista.has(7n), lista.has(12n), lista.has(8n)]).toEqual([true, true, false]);
  });

  it("compara números grandes sem perder precisão", () => {
    const grande = "123456789012345678901234567890";
    const lista = Allowlist.parse([grande]);
    expect(lista.has(BigInt(grande))).toBe(true);
    expect(lista.has(BigInt(grande) + 1n)).toBe(false);
  });

  it("lista vazia nega tudo", () => {
    expect(Allowlist.parse(["7"]).has(7n)).toBe(true);
    const vazia = Allowlist.parse([]);
    expect([vazia.has(1n), vazia.has(7n), vazia.has(0n)]).toEqual([false, false, false]);
  });

  it("zero e negativos nunca estão na lista", () => {
    const lista = Allowlist.parse(["7"]);
    expect(lista.has(7n)).toBe(true);
    expect([lista.has(0n), lista.has(-7n)]).toEqual([false, false]);
  });

  it("recusa na carga toda entrada que não é decimal canônico", () => {
    expect(() => Allowlist.parse(["7"])).not.toThrow();
    const casos = [
      "007",
      "",
      " 7",
      "7 ",
      "+7",
      "-7",
      "0",
      "1e3",
      "0x7",
      "7.0",
      "٧",
      "7\n",
    ];
    const aceitas: string[] = [];
    for (const entrada of casos) {
      try {
        Allowlist.parse([entrada]);
        aceitas.push(JSON.stringify(entrada));
      } catch {
        // esperado: a carga recusa
      }
    }
    expect(aceitas).toEqual([]);
  });

  it("uma entrada ruim derruba a carga inteira, sem lista parcial", () => {
    expect(() => Allowlist.parse(["7", "12"])).not.toThrow();
    expect(() => Allowlist.parse(["7", "007", "12"])).toThrow();
  });
});
