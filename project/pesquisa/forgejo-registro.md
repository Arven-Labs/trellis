# Forgejo 15.0.12: registro, primeiro admin e senha em conta OIDC (medição no CI)

**Data:** 2026-12-08 (Sessão 4). **Pergunta:** o que o Forgejo 15.0.12 faz, medido, com as opções de registro, o primeiro usuário e as contas criadas por OIDC? As hipóteses vinham da leitura do código (ADR 0006, PR #16) e da auditoria do mesmo dia.

**Condição do ambiente (vale para tudo abaixo):** provedor OIDC de teste (`ghcr.io/navikt/mock-oauth2-server:7.0.2`), que injeta os claims que pedimos; imagem `codeberg.org/forgejo/forgejo:15.0.12`; SQLite; HTTP local; `curl` no lugar de navegador; usuários `@bridge.invalid`, senhas geradas e mascaradas. Mede o Forgejo com essa configuração, **não** o TruthID nem a ponte.

**Como foi feito:** PR de medição descartável #18 (`mut/medicao-forgejo-registro`, "NÃO MESCLAR"), autorizado pelo dono (mudança de CI, §4). Cópia fiel do workflow em `medicao/medicao-forgejo-registro.yml` (versão do head `dfc46b5`). Cada cenário sobe uma instância nova e vazia. **O log do Forgejo foi lido por avisos (`[W]`, `warn`, `not valid`, `fallback`, `invalid`) em todos os cenários: nenhum.** Os flags `--admin-group` e `--group-claim-name` existem na versão medida (`add-oauth --help`).

| Run | Head | Cenários |
|---|---|---|
| 48081863162 | `6c56a41` | M1 a M7 |
| 48083269904 | `966b49c` | R1 a R4 |
| 48083823178 | `dfc46b5` | R2 e R4 de novo, sem a trava do `_csrf` |

## Resultados

| # | Configuração | Resultado lido no log | Conclusão |
|---|---|---|---|
| M1 | padrão, sem admin por CLI | 1º login: `IsAdmin true`; 2º login: `false` | **O 1º login OIDC vira admin.** Confirma `auth.go:586-600` |
| M2 | admin criado por CLI antes | `tid-8003`, `is_admin:false`, `login_name:"8003"`, `source_id:1` | Com admin prévio, o login OIDC nasce sem admin |
| M3 | `DISABLE_REGISTRATION=true` | OIDC cria `tid-8004` (`is_admin:false`); `GET /user/sign_up` 200, 0 campos `user_name`, texto "Registration is disabled" | **O OIDC continua criando conta; o formulário local fecha.** Confirma `oauth.go:1076` |
| M4 | `ALLOW_ONLY_INTERNAL_REGISTRATION=true` | callback vai a `/user/link_account`; lista só com `adm` | O OIDC **deixa** de criar conta (o oposto do desejado) |
| M5 | fonte com `--admin-group admins`, usuário com `groups:["users"]`, instância vazia | `IsAdmin true`; callback com **HTTP 500**, mas a conta existe e `/user/settings` dá 200 | **Fora do grupo, ainda vira admin.** Causa do 500 **não diagnosticada** |
| M6 | `ACCOUNT_LINKING=disabled`, conta local `tid-9001` de mesmo nome e e-mail | callback **HTTP 500**; nenhuma conta nova; `/user/settings` 303 (sem sessão) | A vinculação é recusada (o 500 é a tela de erro) |
| M6 | `ACCOUNT_LINKING=auto`, idem | callback 303 para `/`; `/user/settings` 200; lista com os mesmos 2 usuários | **Parcial:** logou e não criou conta nova. A API mostra `tid-9001` com `source_id 0` (a vinculação não altera esse campo), e **o dono da sessão não foi lido**. Consistente com a vinculação, não a prova |
| R1 | padrão | `GET /user/settings/account` 200, 3 campos de senha, `old_password` ausente; `POST` só com a sessão OIDC: 303; Basic auth `tid-8010` com a senha nova na API: **HTTP 200, login=tid-8010** | **A conta criada por OIDC define senha sem `old_password` e entra sem a ponte** |
| R1 | `EXTERNAL_USER_DISABLE_FEATURES=manage_password` | 1 campo de senha; `POST`: **404**; Basic auth: **401** | `manage_password` desligado fecha o caminho |
| R3 | `ALLOW_ONLY_EXTERNAL_REGISTRATION=true` | OIDC cria `tid-8012`; formulário local fechado ("Registration is disabled", 0 campos `user_name`) | Alternativa a `DISABLE_REGISTRATION` com o mesmo efeito observado |
| M7, R4 | token de API só com a sessão OIDC | a página `/user/settings/applications` só traz o formulário de OAuth2 (o de token é montado por script); `POST /applications`: 405; `POST /applications/tokens/new`: 200, mas `tok-r4` não listado | **Não medido** |
| R2 | 2FA local barra o login OIDC? | a página de enroll só tem o campo `passcode`; nenhum segredo em texto (provável QR), então o código TOTP não foi gerado | **Não medido** |

## O que isto muda
- "Admin por CLI antes de abrir o login" é pré-condição **medida** (M1, M2), e o `ADMIN_GROUP` não protege uma instância vazia (M5).
- A hipótese "fechar o registro local desliga o OIDC" **caiu** (M3, R3).
- **Achado novo (R1, vindo do auditor):** a conta OIDC pode ganhar senha e entrar por Basic auth, contornando ponte, lista de permitidos, revogação e sessão curta. Entra na P-08 com `EXTERNAL_USER_DISABLE_FEATURES=manage_password`.
- O `POST` de conta funcionou **sem** o campo `_csrf` (não o achei em nenhuma página; o mecanismo de CSRF do Forgejo 15 não foi investigado).

## Limites
- Nada com o TruthID real, navegador real, PKCE, expiração do `id_token`, banco que não seja SQLite.
- O HTTP 500 de M5 e M6 não foi diagnosticado; em M6 `disabled` é a tela de recusa, em M5 não sei a causa.
- Três linhas "não medido" acima (M7, R4, R2) continuam só como leitura de código no ADR 0006.
- O token CSRF e o formulário de token mudam por versão: a conclusão vale para 15.0.12.
