# 0005: Base da v1: Forgejo 15 LTS

**Data:** 2026-12-08

## Contexto
O ADR 0003 fixou site com identidade soberana e compatibilidade Git; o 0004, integração sem fork e login web por ponte OIDC. Sobravam Gitea e Forgejo (P-01). A medição de login OIDC com `sub` numérico e sem e-mail (`project/pesquisa/ponte-oidc.md`) mostrou comportamento **igual** em Gitea 28.4.0 e Forgejo 17.0.2 e 15.0.12, então o OIDC não desempata. O desempate vem dos relatórios `gitea.md` e `forgejo.md`:
- Governança: Forgejo sob associação sem fins lucrativos (Codeberg e.V.); Gitea com "liderança e suporte comercial da CommitGo, Inc." (lido, `about.gitea.com`).
- Federação (ActivityPub/ForgeFed): no Forgejo 17.0.2, duas instâncias trocam seguidor e notas (medido), e o projeto a chama de experimental; no Gitea 28.4.0, com a federação ligada, os endpoints devolvem 501 (medido).
- Releases: o Forgejo 15.0 é LTS até 2027-07-15 (lido).
- Licença: Gitea MIT; Forgejo GPL-3.0-or-later desde a v9.0.0 (medido o `LICENSE`).

## Decisão
Decisão do dono, em 2026-12-08: a base da v1 é o **Forgejo 15 LTS** (hoje 15.0.12), usado sem modificação.

## Alternativas descartadas
- **Gitea:** MIT sem ressalva e ritmo de releases medido, mas sem federação e com liderança comercial. Pesou menos que os dois pontos do Forgejo.
- **Radicle:** fora da v1 pelo ADR 0003.

## Consequências
- A GPL-3.0 pesa pouco enquanto o trellis só integrar, sem distribuir código derivado. Se houver fork, um novo ADR trata a licença. Não há parecer jurídico.
- O 15 LTS acaba em 2027-07-15: a migração para o 19 LTS (prevista para 2027-04-15) entra no calendário.
- A federação é experimental, segundo o próprio projeto: a v1 não depende dela.
- A comparação foi assimétrica na data da decisão: Forgejo lido contra Gitea medido. **O ritmo do Forgejo foi medido depois (P-07, 2026-12-13, `pesquisa/forgejo.md` §12):** na janela do Gitea, 38 tags em 21 datas, 12 delas na linha 15 LTS desde o lançamento, sem meses vazios desde abril; fev e nov (até o dia 15) sem release. O calendário planejado bateu com o real. A contagem de avisos de segurança não é comparável com a do Gitea (unidades diferentes). A medição não muda a decisão. As afirmações do Forgejo sobre o Gitea não foram verificadas.
- A política de IA do upstream do Forgejo só pesa se o dono contribuir de volta ao projeto (P-04).
