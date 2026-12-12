# trellis: Visão geral

## O que é
Plataforma de colaboração em código inspirada no GitHub, alinhada a soberania digital e interoperabilidade. Princípio: reutilizar infraestrutura existente (Gitea, Radicle ou híbrido) e desenvolver só o diferencial (identidade portátil com TruthID, autoria e verificabilidade). Detalhes e plano de investigação no `SPEC.md`.

## Stack
- **Base da v1:** Forgejo 15 LTS (ADR 0005), sem fork. Site no navegador, compatível com Git; o Radicle fica como horizonte (ADR 0003).
- **Login com TruthID:** ponte OIDC própria em `bridge/` (ADR 0004 e 0006): TypeScript, Node, `oidc-provider` 9.16.1, Vitest. O Forgejo a vê como um provedor OIDC comum.

## Licença
MIT (ADR 0002).

## Status
Prova de conceito da ponte (P-06), atualizado em 2026-12-12:
- **Pronto (fatias 1, 2a e 2b):** núcleo de aprovação, provedor OIDC, limites, servidor, rotas de interação e fluxo ponta a ponta. Nessas fatias a ponte rodava **só com SDK e QR injetados** (a 3a, abaixo, liga os reais).
- **Medido (3b, PRs de medição descartáveis):** a ponte contra o Forgejo 15.0.12 real e num Chrome 158 real (ADR 0006, "Fatia 3b" a "3b-4").
- **Feita (3a, PR #181, 2026-12-12):** SDK real (`truthid-sdk` 0.2.1, só para a PoC por dispensa do dono), QR em SVG inline, `main.ts` e trava do relay. O `ws` do `viem` 1.x não é alcançável **por leitura**, não por execução. ~~A ponte ainda não tem build nem `start`~~ (PR #201, Sessão 12: `npm run build` e `npm start`, smoke no CI). O login com o TruthID real não foi verificado.
- **Próximo:** a P-08 antes de abrir o forge a mais gente; onde a ponte roda (Docker, serviço, proxy TLS) ainda não foi decidido. Build e `start` já existem (PR #201).
- **Risco aceito só para a PoC:** relay de QR (C1). Rever na P-08 antes de abrir o forge a alguém além do dono e de testadores listados; o fechamento real é a P121 do truthid.

Pendências e histórico: `PENDING.md` e `SESSIONS.md`.
