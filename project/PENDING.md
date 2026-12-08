# trellis: Pendências

Decisões em aberto, vindas do `SPEC.md`. Marque como resolvida citando o ADR.

## Em aberto

| ID | Pendência | Observação |
|---|---|---|
| P-06 | Ponte OIDC entre o TruthID (challenge-response) e o forge | ADR 0004. Toca autenticação (§4): confirmação do dono e `security-auditor`. `sdk/` e `integration/` do truthid lidos (Sessão 3): sem OIDC; `verifyAuthResponse()` devolve `identityId` (candidato a `sub`). Medido: a ponte precisa emitir `email` sintético e `nickname` (sem e-mail o auto-registro recusa nos três forges). Plano aprovado em 2026-12-08; falta o Passo 0 de dependências (biblioteca OIDC), o ADR 0006 (o 0005 ficou com a base) e o `security-auditor`. Base fixada: Forgejo 15 LTS (ADR 0005). A P-03 depende dela |
| P-03 | Diferencial a validar numa prova de conceito | Etapa 3; um só. Candidato natural: login com TruthID pela ponte (P-06) |
| P-04 | Vale manter um projeto próprio? | Etapa 4; preferir contribuir a um projeto existente se bastar |
| P-05 | Marca e domínio | O nome `trellis` tem homônimos conhecidos |
| P-07 | Medir o ritmo real de releases do Forgejo | Hoje só a política e o calendário foram lidos; o Gitea teve a cadência medida pela API (18 releases em 12 meses). Sem isso, a comparação do ADR 0005 é assimétrica. Não bloqueia nada |

Resolvidas: nome (ADR 0001), licença (ADR 0002), objetivo da v1 (P-02, ADR 0003), base tecnológica (P-01, ADR 0005).
