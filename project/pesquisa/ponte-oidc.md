# Login OIDC com `sub` numérico e sem e-mail (P-06)

**Data:** 2026-12-08. **Pergunta:** Gitea e Forgejo aceitam login por OIDC externo quando o token tem `sub` numérico (como o `identityId` do TruthID) e não tem e-mail? O que cada um exige de claims?

**Como mediu:** workflow `medicao/medicao-ponte-oidc.yml`, no CI, em PR rascunho descartável (#11, "NÃO MESCLAR"). Matriz: Gitea 28.4.0, Forgejo 17.0.2 e Forgejo 15.0.12 (imagens por tag). Provedor OIDC: `ghcr.io/navikt/mock-oauth2-server:7.0.2`, não o TruthID. Fluxo por `curl`, sem navegador. SQLite. Nada rodou na VM. Os usuários são sintéticos (`@bridge.invalid`).

**Rodadas (só a R3 sustenta as conclusões):**
- R1, run 47979847150 (head `04ebc6e`): **inválida**. Configurei `oauth2_client.USERNAME=preferred_username`, que não é valor aceito (`userid`, `nickname` ou `email`). Copiei o valor do roteiro da Sessão 2 sem conferir; o Forgejo 15 avisou `Username setting is not valid ... will fallback to 'nickname'`. Não separava "falta e-mail" de "falta nome".
- R2, run 47980105896 (head `644866c`): `USERNAME=nickname` e claim `nickname`. Sustenta C1 a C4. Em C5 a C7 faltava e-mail, e eles falharam por isso.
- R3, run 47980307871 (head `a68c25d`): C5 a C7 refeitos com e-mail sintético.
- Os rótulos de C5 a C7 no log ainda dizem `7001` e `preferred_username`. Os valores reais são os do arquivo. Não reescrevi o workflow para não mudar o que rodou.

## Resultados (idênticos nos três forges)

| Caso | Claims enviados | Resultado | Fonte |
|---|---|---|---|
| C1 | `sub=7001`, `nickname`, sem e-mail | redireciona para `/user/link_account`; nenhuma conta criada | **medido**, R2 |
| C2 | `sub=7002`, `nickname`, sem e-mail, fonte sem o escopo `email` | idem | **medido**, R2 |
| C3 | `sub=7003`, `nickname=tid-7003`, e-mail sintético | conta criada: `login=tid-7003`, `email=tid-7003@bridge.invalid`, `login_name=7003`; `/user/settings` devolve 200 | **medido**, R2 |
| C4 | `sub=7004`, sem `nickname` e sem e-mail | `link_account`; sem conta | **medido**, R2 |
| C5 | `sub=7003` de novo, mesmos claims | callback vai para `/`; continua 1 conta `tid-7003` | **medido**, R3 (pelo `Location` e pela lista de usuários; não conferi o `/user/settings`) |
| C6 | `sub=7003` com `nickname=tid-renomeado` | callback vai para `/`; **continua 1 conta, `tid-7003`**, sem duplicar nem renomear | **medido**, R3 (idem) |
| C7 | `sub=7005`, e-mail próprio, `nickname=tid-7003` (já usado) | `link_account`; nenhuma conta nova | **medido**, R3 |

Motivo da recusa sem e-mail, no log do Gitea: `OAuth2 auto registration (ENABLE_AUTO_REGISTRATION) is enabled but OAuth2 provider "com_email" doesn't return required fields: email` (e `email,nickname` quando faltam os dois). O log do Forgejo não foi lido para essa mensagem; o comportamento observado é o mesmo.

## O que isto permite afirmar e o que NÃO permite

**Permite:** com auto-registro ligado, os três forges exigem e-mail (e nome) no token; `sub` numérico não é problema; o `sub` identifica a conta (`login_name`), e repetir o login ou mudar o `nickname` não cria outra conta; um `nickname` já usado por outro `sub` não cria conta nova.

**Não permite:**
- Afirmar que a ponte real funciona: o provedor foi um mock, não uma ponte com o TruthID.
- Afirmar que o `nickname` diferente do primeiro login fica ignorado em todos os casos: medi uma troca só, depois de a conta existir.
- Dizer o que acontece com o **mesmo e-mail** em `sub` diferentes, com `email_verified:false`, nem com o auto-registro desligado.
- Dizer qual forge é melhor: nos casos medidos Gitea e Forgejo **se comportaram igual**. O desempate da P-01 não saiu daqui.

## Consequências para a ponte (P-06)
- A ponte **precisa emitir** `email` (sintético, único por `identityId`, por exemplo `tid-<identityId>@<domínio da ponte>`) e `nickname`. Isto corrige a decisão 4 do plano ("e-mail só se o forge exigir"): exige.
- `nickname` = `tid-<identityId>` é único por construção, o que evita o caso C7.
- Em C7 a pessoa cai em `link_account`, que pede senha de uma conta local. Não medi se isso permite sequestro; com nome único por construção, o caso não deveria ocorrer.

## Limites da medição
- Provedor de teste, não TruthID; sem navegador; só SQLite; um forge por versão, uma instância.
- Não verificado: chave SSH vinda do OIDC, grupos, ordem de várias fontes, expiração do `id_token`, JWKS rotacionado.
- A imagem do mock-oauth2-server está fixada por tag, não por digest.
