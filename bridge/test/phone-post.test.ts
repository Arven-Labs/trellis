import { describe, expect, it } from "vitest";
import { handlePhonePost } from "../src/phone-post.js";
import {
  DEVICE,
  NONCE_A,
  NONCE_B,
  SIG,
  TTL,
  approves,
  challenge,
  validBody,
  world,
  type WorldOptions,
} from "./helpers.js";

// Controle positivo: o POST válido, no mundo padrão, aprova a identidade 7 na
// interação uid-A. Todo teste de recusa começa por ele, para não passar sobre
// uma implementação que só sabe recusar.
async function controle(options: WorldOptions = {}) {
  const w = world(options);
  const r = await handlePhonePost(validBody(NONCE_A), w.deps);
  return { w, r };
}

describe("handlePhonePost: caminho feliz", () => {
  it("aprova a interação com a identidade que o verificador devolveu", async () => {
    const { w, r } = await controle();
    expect(r).toEqual({ ok: true });
    expect(w.board.consume("uid-A")).toBe(7n);
  });

  it("passa ao verificador o desafio GUARDADO e o ttl da configuração", async () => {
    const w = world({ ttlMs: 15_000 });
    const guardado = challenge(NONCE_A, w.clock.now());
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r.ok).toBe(true);
    expect(w.calls).toHaveLength(1);
    expect(w.calls[0]?.challenge).toEqual(guardado);
    expect(w.calls[0]?.ttlMs).toBe(15_000);
  });

  it("campos extras do corpo são descartados e não alteram o desafio", async () => {
    const w = world();
    const corpo = {
      ...validBody(NONCE_A),
      origin: "https://atacante.example.invalid",
      issuedAt: 0,
      challenge: { origin: "https://atacante.example.invalid" },
    };
    const r = await handlePhonePost(corpo, w.deps);
    expect(r.ok).toBe(true);
    expect(Object.keys(w.calls[0]?.response ?? {}).sort()).toEqual(
      ["approved", "deviceAddress", "nonce", "sessionSignature", "signature"].sort(),
    );
    expect(w.calls[0]?.challenge.origin).toBe("https://ponte.example.invalid");
    expect(w.calls[0]?.challenge.issuedAt).toBe(w.clock.now());
  });

  it("aceita a resposta sem sessionSignature (campo opcional)", async () => {
    const w = world();
    const { sessionSignature: _omitido, ...semSessao } = validBody(NONCE_A);
    const r = await handlePhonePost(semSessao, w.deps);
    expect(r.ok).toBe(true);
  });

  it("aprova só a interação dona do nonce", async () => {
    const w = world();
    w.store.issue("uid-B", challenge(NONCE_B, w.clock.now()));
    const r = await handlePhonePost(validBody(NONCE_B), w.deps);
    expect(r.ok).toBe(true);
    expect(w.board.consume("uid-A")).toBeUndefined();
    expect(w.board.consume("uid-B")).toBe(7n);
  });
});

describe("handlePhonePost: corpo malformado (antes do verificador)", () => {
  const casos: Array<[string, unknown]> = [
    ["null", null],
    ["undefined", undefined],
    ["string", "texto"],
    ["número", 42],
    ["array vazio", []],
    ["array com o corpo dentro", [validBody(NONCE_A)]],
    ["approved string 'false'", { ...validBody(NONCE_A), approved: "false" }],
    ["approved string 'true'", { ...validBody(NONCE_A), approved: "true" }],
    ["approved false", { ...validBody(NONCE_A), approved: false }],
    ["approved 1", { ...validBody(NONCE_A), approved: 1 }],
    ["approved ausente", { ...validBody(NONCE_A), approved: undefined }],
    ["nonce número", { ...validBody(NONCE_A), nonce: 123 }],
    ["nonce vazio", { ...validBody(NONCE_A), nonce: "" }],
    ["nonce objeto", { ...validBody(NONCE_A), nonce: { toString: () => NONCE_A } }],
    ["signature ausente", { ...validBody(NONCE_A), signature: undefined }],
    ["signature sem 0x", { ...validBody(NONCE_A), signature: "cd".repeat(65) }],
    ["signature não hex", { ...validBody(NONCE_A), signature: "0xZZ" }],
    ["signature número", { ...validBody(NONCE_A), signature: 7 }],
    ["deviceAddress número", { ...validBody(NONCE_A), deviceAddress: 7 }],
    ["deviceAddress ausente", { ...validBody(NONCE_A), deviceAddress: undefined }],
    ["deviceAddress curto", { ...validBody(NONCE_A), deviceAddress: "0x123" }],
    ["deviceAddress sem 0x", { ...validBody(NONCE_A), deviceAddress: "ab".repeat(20) }],
    ["deviceAddress com 41 hex", { ...validBody(NONCE_A), deviceAddress: `0x${"ab".repeat(20)}a` }],
    ["deviceAddress não hex", { ...validBody(NONCE_A), deviceAddress: `0x${"zz".repeat(20)}` }],
    ["sessionSignature número", { ...validBody(NONCE_A), sessionSignature: 7 }],
    ["sessionSignature não hex", { ...validBody(NONCE_A), sessionSignature: "0xZZ" }],
    ["signature só '0x' (vazia)", { ...validBody(NONCE_A), signature: "0x" }],
    ["sessionSignature só '0x' (vazia)", { ...validBody(NONCE_A), sessionSignature: "0x" }],
    ["signature com 132 hex (66 bytes)", { ...validBody(NONCE_A), signature: `0x${"cd".repeat(66)}` }],
    ["sessionSignature com 132 hex (66 bytes)", { ...validBody(NONCE_A), sessionSignature: `0x${"cd".repeat(66)}` }],
    ["signature enorme (1 MB de hex)", { ...validBody(NONCE_A), signature: `0x${"cd".repeat(500_000)}` }],
  ];

  it("nega, sem exceção e sem chamar o verificador", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const errados: string[] = [];
    for (const [rotulo, corpo] of casos) {
      const w = world();
      let r: { ok: boolean };
      try {
        r = await handlePhonePost(corpo, w.deps);
      } catch (e) {
        errados.push(`${rotulo}: lançou ${String(e)}`);
        continue;
      }
      if (r.ok !== false || w.calls.length !== 0) {
        errados.push(`${rotulo}: ok=${String(r.ok)} chamadas=${w.calls.length}`);
      }
    }
    expect(errados).toEqual([]);
  });

  it("aceita os tamanhos-limite: nonce de 64 caracteres e assinatura de 65 bytes", async () => {
    const nonce64 = "n".repeat(64);
    const w = world();
    w.store.issue("uid-L", challenge(nonce64, w.clock.now()));
    const r = await handlePhonePost(validBody(nonce64), w.deps);
    expect(r.ok).toBe(true);
    expect(w.calls[0]?.response.signature).toBe(SIG);
  });

  it("nonce de 65 caracteres JÁ EMITIDO nega pelo teto, sem chamar o verificador e sem gastar o nonce", async () => {
    const n64 = "n".repeat(64);
    const n65 = "n".repeat(65);
    const w = world();
    w.store.issue("uid-64", challenge(n64, w.clock.now()));
    w.store.issue("uid-65", challenge(n65, w.clock.now()));
    const r = await handlePhonePost(validBody(n65), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.calls).toHaveLength(0);
    expect(w.store.take(n65)?.uid).toBe("uid-65");
    // controle: o de 64 emitido vale
    expect((await handlePhonePost(validBody(n64), w.deps)).ok).toBe(true);
  });

  it("ttlMs inválido em deps nega sem chamar o verificador e SEM gastar o nonce", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const aceitos: string[] = [];
    for (const ttlMs of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY, 3_600_001]) {
      const w = world();
      const r = await handlePhonePost(validBody(NONCE_A), { ...w.deps, ttlMs });
      if (r.ok || w.calls.length !== 0) aceitos.push(`${String(ttlMs)}: aprovou ou chamou`);
      if (w.store.take(NONCE_A) === undefined) aceitos.push(`${String(ttlMs)}: gastou o nonce`);
    }
    expect(aceitos).toEqual([]);
    const limite = world();
    const ok = await handlePhonePost(validBody(NONCE_A), { ...limite.deps, ttlMs: 3_600_000 });
    expect(ok.ok).toBe(true);
  });

  it("corpo malformado não gasta o nonce: o POST válido seguinte ainda vale", async () => {
    const w = world();
    const ruim = await handlePhonePost({ ...validBody(NONCE_A), approved: "false" }, w.deps);
    expect(ruim.ok).toBe(false);
    const bom = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(bom.ok).toBe(true);
  });
});

describe("handlePhonePost: nonce", () => {
  it("nonce desconhecido nega sem chamar o verificador e sem gastar o nonce válido", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const w = world();
    const r = await handlePhonePost(validBody(NONCE_B), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.calls).toHaveLength(0);
    const depois = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(depois.ok).toBe(true);
  });

  it("o mesmo POST repetido só vale uma vez (replay)", async () => {
    const w = world();
    const primeiro = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(primeiro.ok).toBe(true);
    const segundo = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(segundo).toEqual({ ok: false });
    expect(w.calls).toHaveLength(1);
  });

  it("dois POSTs simultâneos do mesmo nonce: só um chega ao verificador e só um aprova", async () => {
    let liberar!: () => void;
    const portao = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const w = world({
      verify: async () => {
        await portao;
        return { valid: true, identityId: 7n, deviceAddress: DEVICE };
      },
    });
    const a = handlePhonePost(validBody(NONCE_A), w.deps);
    const b = handlePhonePost(validBody(NONCE_A), w.deps);
    liberar();
    const resultados = await Promise.all([a, b]);
    expect(resultados.filter((r) => r.ok)).toHaveLength(1);
    expect(w.calls).toHaveLength(1);
  });

  it("desafio expirado no armazenamento nega sem chamar o verificador", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const w = world();
    w.clock.advance(TTL + 1);
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.calls).toHaveLength(0);
  });
});

describe("handlePhonePost: verificador (falha fechada)", () => {
  it("verificador que lança (RPC fora) nega, não propaga e já gastou o nonce", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const w = world({
      verify: async () => {
        throw new Error("rpc fora");
      },
    });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
    const repetido = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(repetido).toEqual({ ok: false });
    expect(w.calls).toHaveLength(1);
  });

  it("verificador que lança de forma síncrona também nega", async () => {
    const w = world();
    w.deps.verifier = {
      verify: () => {
        throw new Error("falha síncrona");
      },
    };
    const antes = await controle();
    expect(antes.r.ok).toBe(true);
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
  });

  it("valid:false nega e não marca aprovação", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const w = world({ verify: async () => ({ valid: false, reason: "Device is not active" }) });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
  });

  // Caracterização (verde de primeira): `valid` truthy que não é `true` e identityId
  // que não é bigint. O guard `typeof ... "bigint"` é redundante com a allowlist.
  it("valid truthy que não é true, ou identityId number, negam", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const falsos: Array<[string, () => Promise<unknown>]> = [
      ["valid 'yes'", async () => ({ valid: "yes", identityId: 7n })],
      ["valid 1", async () => ({ valid: 1, identityId: 7n })],
      ["identityId number 7", async () => ({ valid: true, identityId: 7 })],
      ["identityId string '7'", async () => ({ valid: true, identityId: "7" })],
      ["resultado undefined", async () => undefined],
      ["resultado null", async () => null],
    ];
    const aceitos: string[] = [];
    for (const [rotulo, impl] of falsos) {
      const w = world({ verify: impl as never });
      const r = await handlePhonePost(validBody(NONCE_A), w.deps);
      if (r.ok) aceitos.push(rotulo);
    }
    expect(aceitos).toEqual([]);
  });

  it("valid:true sem identityId nega", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const w = world({ verify: async () => ({ valid: true, deviceAddress: DEVICE }) });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
  });
});

describe("handlePhonePost: lista de permitidos", () => {
  it("identidade fora da lista nega e não marca aprovação", async () => {
    const base = await controle({ allow: ["7"], verify: approves(7n) });
    expect(base.r.ok).toBe(true);
    const w = world({ allow: ["7"], verify: approves(9n) });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
  });

  it("lista vazia nega até a identidade que o verificador aprovou", async () => {
    const base = await controle({ allow: ["7"] });
    expect(base.r.ok).toBe(true);
    const w = world({ allow: [] });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    expect(w.board.consume("uid-A")).toBeUndefined();
  });

  it("a lista é conferida depois do verificador e com a identidade que ELE devolveu", async () => {
    const w = world({ allow: ["9"], verify: approves(7n) });
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    const w2 = world({ allow: ["7", "9"], verify: approves(9n) });
    const r2 = await handlePhonePost(validBody(NONCE_A), w2.deps);
    expect(r2.ok).toBe(true);
    expect(w2.board.consume("uid-A")).toBe(9n);
  });
});

describe("handlePhonePost: quadro cheio e resposta uniforme", () => {
  it("quadro de aprovações cheio nega", async () => {
    const w = world({ boardMax: 1 });
    expect(w.board.approve("uid-X", 1n)).toBe(true);
    const r = await handlePhonePost(validBody(NONCE_A), w.deps);
    expect(r).toEqual({ ok: false });
    const livre = world({ boardMax: 2 });
    expect(livre.board.approve("uid-X", 1n)).toBe(true);
    expect((await handlePhonePost(validBody(NONCE_A), livre.deps)).ok).toBe(true);
  });

  it("todas as recusas devolvem exatamente { ok: false }, sem pista do motivo", async () => {
    const base = await controle();
    expect(base.r.ok).toBe(true);
    const cenarios: Array<[string, () => Promise<unknown>]> = [
      ["corpo malformado", () => handlePhonePost({ ...validBody(NONCE_A), approved: "x" }, world().deps)],
      ["nonce desconhecido", () => handlePhonePost(validBody(NONCE_B), world().deps)],
      [
        "verificador nega",
        () => handlePhonePost(validBody(NONCE_A), world({ verify: async () => ({ valid: false }) }).deps),
      ],
      [
        "verificador lança",
        () =>
          handlePhonePost(
            validBody(NONCE_A),
            world({
              verify: async () => {
                throw new Error("x");
              },
            }).deps,
          ),
      ],
      ["fora da lista", () => handlePhonePost(validBody(NONCE_A), world({ allow: ["8"] }).deps)],
      ["sem assinatura", () => handlePhonePost({ ...validBody(NONCE_A), signature: SIG.slice(2) }, world().deps)],
    ];
    const errados: string[] = [];
    for (const [rotulo, rodar] of cenarios) {
      const r = await rodar();
      if (JSON.stringify(r) !== JSON.stringify({ ok: false })) {
        errados.push(`${rotulo}: ${JSON.stringify(r)}`);
      }
    }
    expect(errados).toEqual([]);
  });
});
