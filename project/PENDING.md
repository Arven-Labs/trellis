# trellis: Pendências

Decisões em aberto, vindas do `SPEC.md`. Marque como resolvida citando o ADR.

## Em aberto

| ID | Pendência | Observação |
|---|---|---|
| P-06 | Ponte OIDC entre o TruthID (challenge-response) e o forge | ADR 0004. Toca autenticação (§4): confirmação do dono e `security-auditor`. `sdk/` e `integration/` do truthid lidos (Sessão 3): sem OIDC; `verifyAuthResponse()` devolve `identityId` (candidato a `sub`). Medido: a ponte precisa emitir `email` sintético e `nickname` (sem e-mail o auto-registro recusa nos três forges). Base fixada: Forgejo 15 LTS (ADR 0005). **ADR 0006 redigido (PROPOSTO)** com o Passo 0 de dependências (`oidc-provider` 9.16.1, adotar com ressalva). O `security-auditor` o leu em 2026-12-08: **crítico C1, relay de QR** (o celular mostra o host do `callbackUrl`, então a conferência da origem não protege), que só fecha com amarração navegador-celular no app do TruthID (login no mesmo aparelho ou proximidade; o "código de confirmação" não fecha). **Decidido em 2026-12-08: risco aceito só para a prova de conceito**, com revisão na P-08 antes de abrir o forge a alguém além do dono e de testadores listados (ADR 0006); o fechamento real é pendência do truthid, ainda não aberta lá. Admissão na PoC: lista de permitidos por `identityId` na ponte (decidido); para produção e conta local no Forgejo, ainda falta política. Ainda faltam: confiança no RPC, sessão curta na ponte, custódia e rotação da chave, onde a ponte roda. Implementação só depois (tarefa separada, testes primeiro, mutações, auditor). A P-03 depende dela |
| P-03 | Diferencial a validar numa prova de conceito | Etapa 3; um só. Candidato natural: login com TruthID pela ponte (P-06), só com as pré-condições da P-08 |
| P-04 | Vale manter um projeto próprio? | Etapa 4; preferir contribuir a um projeto existente se bastar |
| P-05 | Marca e domínio | O nome `trellis` tem homônimos conhecidos |
| P-07 | Medir o ritmo real de releases do Forgejo | Hoje só a política e o calendário foram lidos; o Gitea teve a cadência medida pela API (18 releases em 12 meses). Sem isso, a comparação do ADR 0005 é assimétrica. Não bloqueia nada |
| P-08 | Rever o risco aceito do C1 (relay de QR) antes de abrir o forge a alguém além do dono e de testadores listados | ADR 0006. Não fecha junto com a P-06. Pré-condições da aceitação: lista de permitidos por `identityId`, registro local fechado, admin por CLI, chaves de teste. Lido no Forgejo 15.0.12 (só código, sem executar; Sessão 4): não há reautenticação para token de API nem chave SSH, então o dano do relay é persistência imediata; o primeiro login numa instância vazia vira admin, então o admin sai por CLI antes de abrir o login; `DISABLE_REGISTRATION=true` não desliga o auto-registro por OIDC (hipótese, a medir no CI). Fechamento real do relay: login no mesmo aparelho (fluxo que não existe no app; exige cookie da interação, POST direto desligado e retorno por URL `https` da ponte) ou proximidade; pendência ainda não aberta no truthid (ao abrir, registrar aqui o repo e o ID) |

Resolvidas: nome (ADR 0001), licença (ADR 0002), objetivo da v1 (P-02, ADR 0003), base tecnológica (P-01, ADR 0005).
