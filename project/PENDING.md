# trellis: Pendências

Decisões em aberto, vindas do `SPEC.md`. Marque como resolvida citando o ADR.

## Em aberto

| ID | Pendência | Observação |
|---|---|---|
| P-01 | Base tecnológica: Gitea ou Forgejo (Radicle fora da v1, ADR 0003) | Dados em `project/pesquisa/{gitea,radicle,forgejo}.md`, sem veredito. Falta: licença do Forgejo (GPL-3.0 desde a v9, o trellis é MIT; integração ou fork?) e medir o OIDC com o TruthID real |
| P-03 | Diferencial a validar numa prova de conceito | Etapa 3; um só (ex.: integração opcional com TruthID) |
| P-04 | Vale manter um projeto próprio? | Etapa 4; preferir contribuir a um projeto existente se bastar |
| P-05 | Marca e domínio | O nome `trellis` tem homônimos conhecidos |

Resolvidas: nome (ADR 0001), licença (ADR 0002), objetivo da v1 (P-02, ADR 0003).
