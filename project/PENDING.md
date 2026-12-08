# trellis: Pendências

Decisões em aberto, vindas do `SPEC.md`. Marque como resolvida citando o ADR.

## Em aberto

| ID | Pendência | Observação |
|---|---|---|
| P-01 | Base tecnológica: Gitea ou Forgejo (Radicle fora da v1, ADR 0003) | Dados em `project/pesquisa/{gitea,radicle,forgejo}.md`, sem veredito. Integração, sem fork (ADR 0004), então a licença do Forgejo pesa pouco. Medido (`pesquisa/ponte-oidc.md`): no login OIDC com `sub` numérico e sem e-mail, Gitea 28.4.0 e Forgejo 17.0.2 e 15.0.12 se comportaram **igual**, então o OIDC não desempata. Falta outro critério para escolher entre os dois |
| P-06 | Ponte OIDC entre o TruthID (challenge-response) e o forge | ADR 0004. Toca autenticação (§4): confirmação do dono e `security-auditor`. `sdk/` e `integration/` do truthid lidos (Sessão 3): sem OIDC; `verifyAuthResponse()` devolve `identityId` (candidato a `sub`). Medido: a ponte precisa emitir `email` sintético e `nickname` (sem e-mail o auto-registro recusa nos três forges). Plano aprovado em 2026-12-08; falta o Passo 0 de dependências (biblioteca OIDC), o ADR 0005 e o `security-auditor`. A P-03 depende dela |
| P-03 | Diferencial a validar numa prova de conceito | Etapa 3; um só. Candidato natural: login com TruthID pela ponte (P-06) |
| P-04 | Vale manter um projeto próprio? | Etapa 4; preferir contribuir a um projeto existente se bastar |
| P-05 | Marca e domínio | O nome `trellis` tem homônimos conhecidos |

Resolvidas: nome (ADR 0001), licença (ADR 0002), objetivo da v1 (P-02, ADR 0003).
