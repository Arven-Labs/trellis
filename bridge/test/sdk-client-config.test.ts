import { beforeEach, describe, expect, it, vi } from "vitest";

// MOCK do `truthid-sdk`: prova só que a ponte monta o cliente com a rede e o RPC da
// configuração e repassa o desafio e o TTL. NÃO prova o que o SDK real devolve.
const chamadas = vi.hoisted(() => ({
  construtor: [] as unknown[],
  verificacoes: [] as unknown[],
}));
vi.mock("truthid-sdk", () => ({
  TruthIDClient: class {
    constructor(config: unknown) {
      chamadas.construtor.push(config);
    }
    verifyAuthResponse(params: unknown): Promise<{ valid: boolean }> {
      chamadas.verificacoes.push(params);
      return Promise.resolve({ valid: true });
    }
  },
}));

import { createSdkVerifier } from "../src/sdk-client.js";
import { challenge, NONCE_A, TTL, validBody } from "./helpers.js";
import { validConfig } from "./config-helpers.js";

describe("verificador do SDK", () => {
  beforeEach(() => {
    chamadas.construtor.length = 0;
    chamadas.verificacoes.length = 0;
  });

  it("monta o cliente com a rede e o RPC da configuração", () => {
    createSdkVerifier(
      validConfig({ TRELLIS_NETWORK: "base-mainnet", TRELLIS_RPC_URL: "https://rpc.example.invalid/k" }),
    );
    expect(chamadas.construtor).toEqual([
      { network: "base-mainnet", rpcUrl: "https://rpc.example.invalid/k" },
    ]);
  });

  it("sem RPC na configuração, não passa a chave rpcUrl (o SDK usa o padrão da rede)", () => {
    createSdkVerifier(validConfig());
    expect(chamadas.construtor).toEqual([{ network: "base-sepolia" }]);
    expect(Object.keys(chamadas.construtor[0] as object)).toEqual(["network"]);
  });

  it("repassa desafio, resposta e TTL ao SDK e devolve o resultado dele", async () => {
    const verifier = createSdkVerifier(validConfig());
    const desafio = challenge(NONCE_A, 5);
    const resposta = validBody(NONCE_A) as never;
    const resultado = await verifier.verify({ challenge: desafio, response: resposta, ttlMs: TTL });
    expect(chamadas.verificacoes).toEqual([{ challenge: desafio, response: resposta, ttlMs: TTL }]);
    expect(resultado).toEqual({ valid: true });
  });
});
