import { createApp } from "./app.js";

// Ponto de entrada fino: a lógica está em `createApp` (testada). Sem teste próprio.
try {
  const app = createApp(process.env);
  // Erro do `listen` (porta em uso, host inválido) sai no mesmo formato, sem stack.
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
