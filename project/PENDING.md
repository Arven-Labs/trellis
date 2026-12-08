# trellis: Pendências

Decisões em aberto, vindas do `SPEC.md`. Marque como resolvida citando o ADR.

## Em aberto

| ID | Pendência | Observação |
|---|---|---|
| P-01 | Base tecnológica: Gitea ou Forgejo (Radicle fora da v1, ADR 0003) | Dados em `project/pesquisa/{gitea,radicle,forgejo}.md`, sem veredito. Integração, sem fork (ADR 0004), então a licença do Forgejo pesa pouco. Falta o desempate: qual aceita melhor um provedor OIDC externo (não medido). O TruthID não expõe OIDC, então a medição é contra a ponte da P-06 ou contra um provedor de teste |
| P-06 | Ponte OIDC entre o TruthID (challenge-response) e o forge | ADR 0004. Toca autenticação (§4): confirmação do dono e `security-auditor`. Desenho, custo e onde roda: não definidos. Antes, ler `sdk/` e `integration/` do truthid, que ainda não li. A P-03 depende dela |
| P-03 | Diferencial a validar numa prova de conceito | Etapa 3; um só. Candidato natural: login com TruthID pela ponte (P-06) |
| P-04 | Vale manter um projeto próprio? | Etapa 4; preferir contribuir a um projeto existente se bastar |
| P-05 | Marca e domínio | O nome `trellis` tem homônimos conhecidos |

Resolvidas: nome (ADR 0001), licença (ADR 0002), objetivo da v1 (P-02, ADR 0003).
