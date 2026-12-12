import { createApp } from "./app.js";

// Ponto de entrada fino: a lógica está em `createApp` (testada). O que é só dele (saída, código de saída, escuta) tem o smoke em `bridge/smoke/`.
try {
  const app = createApp(process.env);
  // Erro do servidor (porta em uso, host inválido; vale também depois do listen) sai no mesmo formato, sem stack.
  app.bridge.server.once("error", (e) => {
    console.error(`ponte: ${e.message}`);
    process.exit(1);
  });
  app.bridge.server.listen(app.port, app.host, () => {
    console.warn(
      "AVISO: relay de QR aceito só para prova de conceito (ADR 0006, C1). Não abra o forge a quem não é testador listado.",
    );
    console.log(`ponte ouvindo em ${app.host}:${app.port}`);
  });
} catch (e) {
  console.error(`ponte: ${e instanceof Error ? e.message : "falha ao iniciar"}`);
  process.exit(1);
}
