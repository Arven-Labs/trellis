import qrcode from "qrcode-generator";
import { describe, expect, it } from "vitest";
import { createLoginRenderer, qrPayload } from "../src/qr.js";
import { validConfig } from "./config-helpers.js";
import { challenge, NONCE_A } from "./helpers.js";

const config = validConfig();
const desafio = challenge(NONCE_A, 1_700_000_000_000);

// O que o QR carrega, gerado pela própria biblioteca com os parâmetros do contrato
// (versão automática, correção de erro M, SVG escalável com margem de 4 módulos).
function svgEsperado(texto: string): string {
  const qr = qrcode(0, "M");
  qr.addData(texto);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
}

describe("payload do QR", () => {
  it("leva a ação, o desafio inteiro e o callbackUrl em /phone da origem configurada", () => {
    expect(JSON.parse(qrPayload(config, desafio))).toEqual({
      action: "truthid-auth",
      challenge: desafio,
      callbackUrl: `${config.origin}/phone`,
    });
  });

  it("o callbackUrl é da origem, não do issuer (issuer com caminho, origin sem)", () => {
    const c = validConfig({ TRELLIS_ISSUER: "https://ponte.example.invalid/x" });
    expect(c.issuer).not.toBe(c.origin);
    const payload = JSON.parse(qrPayload(c, desafio)) as { callbackUrl: string };
    expect(payload.callbackUrl).toBe("https://ponte.example.invalid/phone");
  });

  it("um desafio de outra origem não muda o callbackUrl (vale a origem da configuração)", () => {
    const outro = { ...desafio, origin: "https://outra.example.invalid" };
    const payload = JSON.parse(qrPayload(config, outro)) as { callbackUrl: string };
    expect(payload.callbackUrl).toBe(`${config.origin}/phone`);
  });
});

describe("tela de login", () => {
  const html = createLoginRenderer(config)(desafio);

  it("mostra o QR do payload como SVG inline, o mesmo que a biblioteca gera para ele", () => {
    expect(html).toContain(svgEsperado(qrPayload(config, desafio)));
  });

  it("explica o que fazer, em português", () => {
    expect(html).toContain("Escaneie o QR com o app TruthID");
  });

  it("não carrega nada externo e não escreve o desafio em texto (CSP default-src 'none')", () => {
    const achados = ["<script", "<img", "<a ", "href=", "src=", NONCE_A].filter((t) =>
      html.includes(t),
    );
    expect(achados).toEqual([]);
    // O único endereço é o `xmlns` do SVG: um nome de espaço, não uma requisição.
    expect(html.match(/https?:[^"]*/g)).toEqual(["http://www.w3.org/2000/svg"]);
  });

  it("dois desafios diferentes dão QRs diferentes", () => {
    const outro = createLoginRenderer(config)(challenge("33333333-3333-4333-8333-333333333333", 1));
    expect(outro).not.toBe(html);
  });
});
