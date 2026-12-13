# Pesquisa: Forgejo como base candidata (Etapa 1 da SPEC)

> Registro de medição, sem veredito de escolha. Quem decide a base é o dono, na Etapa 2 da SPEC.

## Cabeçalho

| Campo | Valor |
|---|---|
| Versões testadas | Forgejo **17.0.2** (estável) e **15.0.12** (LTS). Ambas reportam `+gitea-1.22.0` no `forgejo --version` e em `/api/v1/version` |
| Imagens | `codeberg.org/forgejo/forgejo:17.0.2` (digest `sha256:879f4f10a98e3e167b32cde5f7ae3af0163d50bfacf567559a27a0e95a95670c`) e `codeberg.org/forgejo/forgejo:15.0.12` (digest `sha256:9a95f97ccfdf374472c96d958f6e3788d54076e0349fdce7af56ba8541d066b2`) |
| Commits das tags no Forgejo | `v17.0.2` = `eea4b0052f24f5ee986b46c00ebf30bdbbf654cb` (2026-11-18); `v15.0.12` = `94c6cd65f5c25043e5c9fdb9328d1b8d3f89941a` (2026-11-18) |
| Data (`date -u`) | Mon Dec  7 20:25:39 UTC 2026 (início do registro; os runs R1 a R6 começaram entre 19:52 e 20:20 UTC) |
| Commit do repo trellis | `57c5bc4` (`origin/main` quando a branch `forgejo` foi criada) |
| Medição | PR rascunho #3 "NÃO MESCLAR", branch `mut/medicao-forgejo`, workflow `medicao-forgejo` (`on: pull_request`), cada versão em um job, runner `ubuntu-24.04`, Docker 28.0.4, git 2.56.1 |
| Runs da medição | R1 `47904589455` (`eb5bd8091c1bcdab6dfa774c1e767e65910cd5bb`), R2 `47905767171` (`43873840cc60783e1e03aebc33cdae4f8dafe4b0`), R3 `47906824702` (`dda77e0d83e688ef678513f18b6f01da9c053660`), R4 `47908230806` (`e6097ceb96c1f144d01d16b6fc179c5ee1e6cd1b`), **R5 `47908921147` (`ce4f5765cc0c3b16212cbae8431cbe08dd542a8a`)**, **R6 `47910294857` (`5bfa54671cfe5f3b3696a80db65830a0412ebd59`)**. Todos concluíram `success` nos dois jobs |

As rodadas R1 a R4 foram intermediárias: corrigiram erros do meu próprio roteiro (premissa errada, falta de espera por tarefa assíncrona) e acrescentaram passos (detalhes em "Limites desta medição"). **Os fatos deste documento vêm do log de R5 e do de R6** (R6 só para o passo da chave SSH e onde a seção citar). R5 e R6 têm o mesmo roteiro, exceto uma linha do passo de chave SSH (R6 acrescenta a busca do `_csrf`); comparei os dois por diff de linhas-chave normalizado (hashes, datas, ids) e depois conferi cada diferença no log. **As diferenças entre R5 e R6 não são só os ids de chave GPG:**
- ids de chave GPG gerados em cada run (esperado);
- tamanho do `dump.zip`: 17.0.2, 675.283 (R5) e 727.306 (R6) bytes; 15.0.12, 7.783.063 (R5) e 7.855.732 (R6);
- arquivos no zip: `repos/alice` 284 (R5) e 279 (R6) na 17.0.2, 438 e 439 na 15.0.12; `repos/bob` 67 e 66 na 17.0.2;
- PRs importados do GitHub (migração com `service:github`): 5 (R5) e 6 (R6) nas duas versões; o log imprime, sem rótulo, 5 e 5 (R5) e 6 e 6 (R6) para `/pulls` e `/issues` da API do GitHub (o repositório de origem mudou entre os runs; não investiguei o quê);
- `federated_user_activity` em F1 na 17.0.2: R5, 1 linha ("alice opened issue alice/frepo#1"); R6, 2 linhas (1: "alice created a new repository: alice/frepo"; 2: "alice opened issue alice/frepo#1");
- R6 tem um `POST .../activitypub/user-id/1/inbox` 204 a mais em F1 (3 contra 2 em R5; o `202` em F2 é um só nos dois).

Os resultados de cada seção valem para os dois runs, exceto onde a seção cita uma dessas diferenças.

### Como ler as marcações

- **medido**: rodei o comando no CI; o log do run é a prova. Cito o passo do workflow (`NN ...`) e a saída relevante. Tudo que está "medido" vale para as duas versões, **salvo quando a linha diz "só 17.0.2" ou "só 15.0.12"**.
- **lido**: li o texto da fonte citada (URL e, quando existe, commit ou data). Não o executei.
- **não verificado**: não medi nem li; digo por quê.

Nada aqui mede aparência, usabilidade da interface web ou a experiência de contribuir pelo navegador: o CI não alcança isso.

### Configuração das instâncias medidas

Todas as instâncias são containers efêmeros do runner (SQLite, `DISABLE_SSH=true`, `INSTALL_LOCK=true`, `DOMAIN=localhost`), configuradas por variáveis `FORGEJO__<seção>__<chave>`. Desvios do padrão, por instância:

| Instância | Porta | Desvio do padrão (medido no script) |
|---|---|---|
| A (principal) | 3000 | `ENABLE_PUSH_CREATE_USER=true`; `[webhook] ALLOWED_HOST_LIST=loopback` (para receber webhook em `localhost`) |
| S (assinatura do servidor) | 3004 | `[repository.signing]` acrescentado ao `app.ini` com o container parado: `FORMAT=ssh`, chave dedicada; configurado para assinar commit inicial, CRUD, wiki e merge (`WIKI=always` foi configurado, mas **nenhum commit de wiki foi testado**) |
| F1 | 3001 | `[federation] ENABLED=true`, `INSECURE_ALLOW_INVALID_HOSTS=true` (assinatura exigida: padrão) |
| F2 | 3002 | igual a F1 e `SIGNATURE_ENFORCED=false` |
| C (consumidor OIDC) | 3003 | `[oauth2_client] ENABLE_AUTO_REGISTRATION=true` |
| E (rede isolada) | 3000 numa rede `docker network create --internal` | padrão |

Usuários `adm`, `alice`, `bob`, `carol`, `dave` com e-mail `@example.invalid`, criados por `forgejo admin user create`. A senha é gerada no job (`openssl rand -hex 16`), mascarada com `::add-mask::`, nunca impressa. Nenhum dado pessoal.

---

## 1. Licença, por versão

| Fato | Marcação | Fonte |
|---|---|---|
| `LICENSE` na tag `v8.0.3`: as três primeiras linhas são "Copyright (c) 2022 The Forgejo Authors / Copyright (c) 2016 The Gitea Authors / Copyright (c) 2015 The Gogs Authors", sha256 `18104016e32989617f64d874f8246985ae48b93ed647aea86a00ce26a324d2ab` | medido (as 3 linhas e o sha256) | passo `00`, saída `LICENSE@v8.0.3 HTTP 200` (leitura de `code.forgejo.org`, instância do projeto) |
| Que esse `LICENSE` da `v8.0.3` é o texto da licença MIT | lido em `code.forgejo.org`, 2026-12-07, fora do CI (conferido na revisão; o log do passo `00` só tem as 3 linhas de copyright e o sha256) | `https://code.forgejo.org/forgejo/forgejo/raw/tag/v8.0.3/LICENSE` |
| `LICENSE` em `v9.0.0`, `v15.0.12` e `v17.0.2`: **idênticos entre si**, "GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007", sha256 `3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986` | medido | passo `00`; a identidade dos três arquivos vem da igualdade dos sha256 |
| Commit que troca o arquivo: `94631ccef67eb385f416feb9017214f3da99ab3a`, mensagem "Forgejo v9.0 is GPLv3+" (a data de committer 2024-08-22T09:09:29+02:00 também está no log) | medido | passo `00`, "historico do arquivo LICENSE (branch forgejo)" |
| Data de **autor** desse commit (2024-07-25) | lido em `code.forgejo.org`, 2026-12-07, fora do CI | `GET /api/v1/repos/forgejo/forgejo/git/commits/94631ccef67eb385f416feb9017214f3da99ab3a` |
| Datas das tags: `v8.0.3` (`71658e29530f…`) em 2024-09-06T11:58:45Z; `v9.0.0` (`12a277ed6522…`) em 2024-10-16T03:47:57Z | lido em `code.forgejo.org`, 2026-12-07, fora do CI (não estão no log do passo `00`) | `GET /api/v1/repos/forgejo/forgejo/tags/<tag>`, campo `commit.created` |
| README de `v17.0.2`: "Forgejo is distributed under the terms of the GPL version 3.0 or any later version … All Forgejo versions before v9.0 are distributed under the MIT license." (o "or any later version" vem do README e do FAQ; o arquivo `LICENSE` é o texto da GPL v3) | medido (trecho do README da tag impresso no log; o log da 15.0.12 tem o trecho "All Forgejo versions before v9.0 are distributed under the MIT license") | passo `00` |
| FAQ, resposta "Is Forgejo licensed under the AGPL or EUPL?": "No. The license of Forgejo is GPL v3+. In order to prevent a takeover from a for-profit company, it was suggested to change the license to either the AGPL or the EUPL. However, no agreement has been reached." E: "Forgejo versions v9.0 and later are distributed under the terms of the GPL v3+. Forgejo versions up to v8.0 inclusive are distributed under the terms of the MIT license" | lido | <https://forgejo.org/faq/> |
| Contribuições aceitas são GPLv3-or-later e exigem DCO | lido | <https://codeberg.org/forgejo/governance/src/branch/main/AGREEMENTS.md> (commit `c06938ce6e`, 2026-08-21; conferi que o arquivo baixado é igual ao da `main`) |
| O binário publicado em `/assets/licenses.txt` das duas versões traz o texto da GPL v3 no bloco `codeberg.org/forgejo/forgejo` e a lista de licenças de terceiros (1.837.343 bytes na 17.0.2; 1.747.538 na 15.0.12) | medido (só o cabeçalho e o tamanho; a lista de terceiros **não foi analisada**) | passo `07`, "licencas de terceiros embutidas" |

Consequência para o trellis (repo MIT): **pergunta em aberto, não verificada, e questão jurídica**. Se o trellis distribuir código derivado do Forgejo ≥ 9.0, esse código fica sob GPL-3.0-or-later? A leitura do revisor é que há arquivos com SPDX MIT na v17.0.2; eu **não examinei o licenciamento por arquivo**, então o README ("GPL 3.0 or any later version") diz o que o projeto declara, não o que cada arquivo carrega. Operar o Forgejo sem alterá-lo e integrá-lo por API/webhook/OIDC também não foi analisado quanto a licença. O que a medição afirma é só o texto do `LICENSE` por versão (sha256) e o do README.

## 2. Repositório: criar, clonar, publicar

Passos `01` e `02` (17.0.2 e 15.0.12 iguais).

| Teste | Resultado (medido) |
|---|---|
| Criar usuários pela CLI | 5 usuários criados, cada um autentica em `GET /api/v1/user` (200) |
| Criar repo público por API (`POST /user/repos`, `auto_init`) | 201, `default_branch: main` |
| Clone anônimo de repo público | `exit do clone anonimo: 0` |
| Clone autenticado, commit, push por HTTP | `exit do push: 0` |
| Push anônimo para repo público | recusado, `exit do push anonimo: 128` (pede usuário) |
| Push-create (empurrar para repo que não existe), com `ENABLE_PUSH_CREATE_USER=true` | cria `alice/criado-por-push`, privado e vazio |
| Push-create de `bob` no namespace de `alice` | recusado (`unexpected disconnect`), e `GET /repos/alice/invasao` devolve 404 |
| Arquivar, depois excluir um repo | `PATCH archived:true` 200; `DELETE` 204 |

O push-create só funcionou com a opção ligada por mim; **não medi o comportamento com o padrão** (a cheat sheet, lida, diz `ENABLE_PUSH_CREATE_USER: false`; a opção também não está ligada em F1, F2, S, C, E).

Não medido: SSH (o servidor SSH do Forgejo estava desligado em todas as instâncias; todo git foi por HTTP), clonagem por SSH, LFS (a API reporta `lfs_disabled: true` por padrão, passo `07`).

## 3. Contribuição: fork, PR, revisão, merge, AGit, proteção de branch

Passo `03` (iguais nas duas versões).

| Teste | Resultado (medido) |
|---|---|
| `bob` faz fork de `alice/proj` | 202, `fork: true` |
| `bob` abre PR `bob:feat → alice:main` | 201, `mergeable: true`, `flow: 0` |
| `bob` tenta mergear o próprio PR (sem escrita) | 405 `User not allowed to merge PR` |
| `alice` pede mudanças com comentário em linha; `bob` corrige empurrando na mesma branch; `alice` aprova | revisão `REQUEST_CHANGES` ficou `stale: true`, a `APPROVED` `stale: false` |
| `alice` mescla | 200, `merged: true`, `merged_by: alice` (sem retentativa neste run) |
| AGit-flow: `carol`, sem fork e sem escrita, empurra para `refs/for/main` | `exit do push AGit: 0`; PR #2 criado com `flow: 1`, `head: refs/pull/2/head` |
| Branch protection com 1 aprovação obrigatória (`enable_push:false`) | push direto recusado (`Not allowed to push to protected branch main`); merge sem aprovação 405 (`Does not have enough approvals`); com a aprovação de `carol`, merge 200 |

Sobre a "experiência de contribuir de fora": medi que **quem contribui precisa de conta na instância** (anônimo não abre issue: 401 `token is required`; anônimo não empurra) e que há dois caminhos de contribuição com conta (fork + PR e AGit-flow). Contribuir **sem conta por federação** não existe na medição: ver seção 9. A doc de AGit (<https://forgejo.org/docs/latest/user/git-cli/agit-support/>) foi baixada, mas só usei o comportamento medido.

## 4. Issues

Passo `04` (iguais nas duas versões).

| Teste | Resultado (medido) |
|---|---|
| Anônimo cria issue | 401 `token is required` |
| `bob` (sem escrita) abre issue em repo público | 201 (#3) |
| Etiqueta (`bug`), milestone (`v1`) e atribuição a `alice` | 201/200; resposta `"assignees":["alice"],"milestone":"v1"` |
| Comentário de `bob` e busca por "quebra" (global e no repo) | a busca acha a issue na 1ª tentativa depois de 5 s (o indexador é assíncrono; as versões R1 do meu roteiro não esperavam e falharam) |
| Fechar por mensagem de commit (`fixes #3` empurrado para `main`) | issue passa a `closed` |
| Linha do tempo da issue | `label, assignees, milestone, comment, commit_ref, close` |
| Issue em repo privado de outro usuário | 404 para quem não tem acesso |

## 5. Permissões, organizações e identidades

Passo `05` (iguais nas duas versões).

| Teste | Resultado (medido) |
|---|---|
| Repo privado `alice/secret`: `bob` e anônimo | 404 nos dois; `ls-remote` anônimo pede usuário |
| `carol` como colaboradora `read` | `permissions: {admin:false, push:false, pull:true}`; push recusado (`pre-receive hook declined`); abre issue (201) |
| `carol` promovida a `write` | push aceito; `collaborators/carol/permission` = `write` |
| Organização `acme`, equipe `devs` (`write`; unidades `repo.code, repo.issues, repo.pulls`), repo privado `acme/r`, `dave` na equipe | `dave` empurra (aceito); `bob`, de fora, recebe 404 |
| `bob` chama `GET /admin/users` | 403 `user should be the site admin`; `adm` recebe a lista |
| O que um terceiro enxerga de `alice` por `GET /users/alice` | **logado como `bob`: `email: alice@example.invalid`**; anônimo: `email: alice@noreply.localhost`; `avatar_url` aponta para o próprio servidor (`/avatars/<hash>`). Vale com `DEFAULT_KEEP_EMAIL_PRIVATE` no padrão (a doc de configuração diz `false`) |
| Listagem de chaves SSH e GPG de um usuário sem login | 401 nas duas rotas (`/users/alice/keys`, `/users/alice/gpg_keys`) |

Identidade: **o Forgejo guarda identidade local por conta** (nome, e-mail, chaves). Identidade externa: ver seção 10. Autoria portátil (a mesma identidade em instâncias diferentes) **não foi medida**; a federação (seção 9) só cria registros de ator remoto (`federated_user`).

## 6. Assinaturas de commit e de tag

Passos `06` e `07b`.

### 6.1 Chave GPG do usuário

| Caso | Resultado (medido, 17.0.2 e 15.0.12) |
|---|---|
| Cadastrar chave GPG de `alice` (uid = e-mail da conta) | 201, `emails:[{alice@example.invalid, verified:true}]`, `can_sign: true` |
| Commit sem assinatura | `verified: false`, `reason: gpg.error.not_signed_commit` |
| Commit assinado com a chave cadastrada | `verified: true`, `reason: "alice / <id da chave>"`, `signer: alice@example.invalid` |
| Commit assinado com outra chave (não cadastrada) | `verified: false`, `reason: gpg.error.no_gpg_keys_found` |
| Commit assinado com a chave cadastrada, **autor e committer com e-mail `outro@example.invalid`** (e-mail que **não pertence a nenhuma conta** da instância) | `verified: true`, `signer: alice@example.invalid` |
| Idem, só o committer com `outro@example.invalid` (autor = alice) | `verified: true`, `signer: alice@example.invalid` |
| Idem, com o e-mail de **outra conta existente** (por exemplo `bob@example.invalid`) | **não medido** |
| Tag anotada assinada com GPG | `GET /git/tags/<id>` → `verified: true` |
| Premissas conferidas no próprio script: o objeto de cada commit tem (ou não) a assinatura esperada e os e-mails de autor/committer são os do cenário | linha `premissas dos commits` do passo `06` (`assinatura_gpg=1` / `assinatura_ssh=1` / `0` por commit) |

**O que isto permite afirmar:** no Forgejo, `verified: true` diz "o commit foi assinado por uma chave cadastrada em uma conta e a assinatura confere". O campo `signer` mostra o e-mail do dono da chave. **Não** permite afirmar que o e-mail do autor ou do committer do commit pertence ao dono da chave **quando o e-mail do commit não pertence a nenhuma conta**: nos dois casos medidos o e-mail do commit era `outro@example.invalid`, sem conta, e o `verified` continuou `true`. O caso do e-mail de outra conta existente **não foi medido**; a leitura do revisor é que o código da v17.0.2 o trata por outro ramo (`models/asymkey/gpg_key_object_verification.go`), o que não conferi. (Medi a resposta da API; a tela web mostra a mesma informação com outro texto, mas **não conferi a tela**.)

### 6.2 Chave SSH do usuário (cadastrada na conta)

| Caso | Resultado (medido) |
|---|---|
| Cadastrar chave SSH de `alice` | 201; **só 17.0.2**: o campo `verified` existe na resposta (`false`) e na definição `PublicKey` do swagger; **só 15.0.12**: a definição `PublicKey` do swagger não tem o campo `verified` (a lista de chaves não o traz; o `jq` do script mostra `null`) |
| Commit assinado por SSH com a chave cadastrada, chave ainda não verificada | `verified: false`, `reason: gpg.error.no_gpg_keys_found` (nas duas versões) |
| Página `Settings → Keys` | tem botão "Verify" por chave (`?verify_ssh=<fingerprint>`) e o texto "SSH keys that have been verified can be used to verify SSH-signed Git commits" |
| **Verificar a chave pelo fluxo da página** (obter o token da página, assinar com `ssh-keygen -Y sign -n localhost`, `POST type=verify_ssh`) | **não consegui concluir**: o POST devolveu HTTP 200 e a chave continuou `verified: false`/`null` nas duas versões, e o mesmo commit continuou `no_gpg_keys_found` (R5 e R6). Em R6 o script procurou `name="_csrf" value="…"` na página de chaves e não achou (`_csrf encontrado na pagina: NAO`), então o POST saiu com `_csrf` vazio. Isso, sozinho, não explica a falha: no passo do OIDC (R5 e R6, nas duas versões) o log também diz `csrf login em A obtido: NAO`, os campos do formulário de autorização listados não incluem `_csrf`, e mesmo assim o login (303) e o grant funcionaram com `_csrf` vazio. **A causa da falha não foi identificada.** A mensagem de erro **não foi capturada**: o filtro do script cortou a saída com `head -8` e o que apareceu é só boilerplate de JavaScript da página; o erro do servidor provavelmente foi para o log do container `fgA`, que o passo `99` não varre (seção 8). Leitura do revisor (não medida por mim): uma assinatura inválida re-renderiza a página com 200 (`models/asymkey/ssh_key_verify.go`, `routers/web/user/setting/keys.go` na v17.0.2), e o PR #5 (Gitea) conseguiu 303 e `verified: true` pelo mesmo fluxo. **Uma rodada que imprimisse o flash completo e o log do `fgA` fecharia a dúvida; não foi feita.** Então "commit assinado por SSH do usuário é verificado" está **não verificado** |

Resultado líquido do que foi medido sobre SSH do usuário: com a chave **não** verificada, o Forgejo **não** marca como verificado o commit assinado por SSH. O que acontece depois da verificação ficou sem medir.

### 6.3 Exigir commits assinados na branch

Medido (iguais nas duas versões): com `require_signed_commits: true` na regra de branch `signed-only`, o push de commit **sem** assinatura é recusado (`pre-receive hook declined`; só na 17.0.2 o servidor imprime `branch signed-only is protected from unverified commit <sha>`, na 15.0.12 a linha `remote:` vem vazia) e o push de um commit novo **assinado por GPG com a chave cadastrada** é aceito, **mesmo com commits não verificados já presentes na história da branch** (ela foi criada, a partir de um `HEAD` que tinha um commit sem assinatura e um assinado por SSH com chave não verificada, antes da regra): o log só aponta o commit novo do push recusado. Commit assinado por SSH de usuário **não** foi testado nesta regra (a chave não ficou verificada).

### 6.4 Assinatura feita pelo próprio servidor (instância S)

Medido, nas duas versões, com `[repository.signing] FORMAT=ssh` acrescentado ao `app.ini` (container parado e religado):

- O commit inicial (`auto_init`) sai assinado: `verified: true`, `reason: "Instancia de teste / SHA256:<fingerprint da chave da instância>"`, `signer: noreply@localhost.invalid`, `committer: alice@example.invalid`.
- Commit feito pela API de conteúdo (`POST /contents/novo.txt`) e o merge de PR saem assinados (`verified: true` na lista de commits). Na resposta do próprio `POST /contents` o campo `commit.verification.verified` veio `null`; só a listagem posterior mostra `true`.
- Conferência independente: clone do repo e `git log --format='%G? %GS'` com `gpg.ssh.allowedSignersFile` contendo só a chave pública da instância dá `G instancia` (assinatura boa) nos três commits.
- `GET /api/v1/signing-key.gpg` devolve 200 com corpo vazio (o formato é SSH) e `GET /api/v1/signing-key.pub` devolve 404. **Como obter a chave pública do servidor** quando o formato é SSH não foi medido por API (a doc tem uma seção "Obtaining the instance signing key", **não lida**).
- Fonte da configuração: <https://forgejo.org/docs/latest/admin/advanced/signing/> (lido: "Repository initialisation, Wiki changes, CRUD actions … Merges from pull requests"; exige git ≥ 2.34.0 e `ssh-keygen` ≥ 8.2p1 para SSH).
- Na instância A (padrão), `[repository.signing]` não aparece no `app.ini` gerado: o padrão **não** assina.

## 7. Webhooks, migração, API e interface

Passo `07`.

| Teste | Resultado (medido) |
|---|---|
| Webhook para um servidor local (com `ALLOWED_HOST_LIST=loopback`) | entregas de `issues` e `push` recebidas, com cabeçalhos `X-Forgejo-*`, e também `X-Gitea-*`, `X-GitHub-*`, `X-Gogs-*` e `X-Hub-Signature`/`X-Hub-Signature-256` no mesmo envio (o mesmo id de delivery e a mesma assinatura sha256; `X-Hub-Signature` traz uma assinatura sha1). Corpo com `action, commit_id, issue, number, repository, sender` (issues) e `after, before, commits, head_commit, pusher, ref, repository, sender` (push) |
| Migração só-git do GitHub (`Arven-Labs/trellis`, repo público, sem token) | 201; `git ls-remote` do repo importado lista 15 refs; o do GitHub, **sem** as `refs/pull/*` (filtradas por mim), lista 6. O `diff` mostra só linhas "a mais" no Forgejo e todas são `refs/pull/<n>/head|merge` (9): as 6 refs restantes (branches, tags, `HEAD`) são **idênticas**, e a migração só-git trouxe também as refs de PR do GitHub |
| Migração com `service:github`, issues, PRs, labels, milestones, releases, sem token | 201; **PRs importados = 5 (R5) e 6 (R6)**, issues importadas = 0. O log imprime, sem rótulo, 5 e 5 (R5) e 6 e 6 (R6) para `/pulls` e `/issues` da API do GitHub; como `/issues` do GitHub inclui PRs, "0 issues reais no GitHub" é **inferência minha**, não medida. **Comentários, revisões e anexos não foram conferidos** |
| Tamanho da API (swagger) | **17.0.2: 331 caminhos, 512 operações; 15.0.12: 314 caminhos, 491 operações** |
| `GET /api/v1/settings/{api,repository,ui}` | respondem; `lfs_disabled: true` por padrão |
| Páginas públicas: hosts externos referenciados no HTML | só `href` para `https://forgejo.org` (e um para `https://codeberg.org` na home); nenhum `src`, `content`, `url()` ou `@import` externo nas páginas medidas (`/`, `/user/login`, `/explore/repos`, `/alice/proj`, `/issues`, `/pulls`, `/src/branch/main`). São links, não carregamento de recurso. Não medi Gravatar com e-mail real |
| Actions (CI embutido) | a rota `GET /repos/.../actions/runs` responde `{"workflow_runs":[],"total_count":0}`; `GET /admin/runners` dá 404; **nenhum runner foi registrado nem workflow executado**. A cheat sheet diz `DEFAULT_ACTIONS_URL = https://data.forgejo.org` (lido: <https://forgejo.org/docs/latest/admin/config-cheat-sheet/>) |

## 8. Backup e restauração

Passo `11` (iguais nas duas versões).

Doc lida: <https://forgejo.org/docs/latest/admin/setup/backup/> — "It is strongly recommended to shut down Forgejo during a backup"; com SQLite e configuração padrão, copiar a pasta de dados cobre banco, repositórios, storage, filas e índices; `SECRET_KEY` e `JWT_SECRET` precisam ser preservados ou valores cifrados (credenciais de webhook, 2FA, segredos de Actions) deixam de abrir.

| Teste | Resultado (medido) |
|---|---|
| `forgejo dump` com o serviço **ligado** (a doc recomenda desligar; isto mede o comando, não a consistência) | gera zip (17.0.2: 675.283 bytes em R5 e 727.306 em R6; 15.0.12: 7.783.063 em R5 e 7.855.732 em R6; **não investiguei a diferença de tamanho entre as versões nem entre os runs**; arquivos em `repos/alice` no zip: 284/279 na 17.0.2 e 438/439 na 15.0.12); contém `repos/alice`, `repos/bob`, `repos/acme`, `data/...` e `forgejo-db.sql` |
| Cópia da pasta `/data` com o container **parado** (8,5 MB na 17.0.2; 9,3 MB na 15.0.12), restaurada numa instância nova (`fgR`) com a mesma configuração e o `app.ini` que veio na cópia | `HEAD main` restaurado = `HEAD` original (mesmo sha); `issues=2`, `pulls=2`, `gpg_keys=1`, `hooks=1` iguais ao original; PR #1 `closed/merged`; lista de commits com os `verified` iguais; login de `alice` continua funcionando |
| Integridade do repo restaurado | `git fsck` num clone novo: `exit=0` |
| `SECRET_KEY` presente no `app.ini` restaurado (só a presença, nunca o valor) | 1 ocorrência |
| Linhas `ERROR`/`PANIC` nos logs (passo `99`) | **não vale como evidência de saúde**: o passo `99` conta `grep -ciE 'error\|panic\|fatal'`, e o Forgejo marca erro como `[E]` (o log de F1 do passo `08` tem 2 linhas `[E]`, e o passo `99` reporta `fgF1: 0`). O padrão não casa `[E]`, e `fgA` (a instância principal) não está entre os containers varridos. Não varri os logs por `[E]` |

**Não verificado:** restaurar **a partir do `dump.zip`** (só medi o comando de geração e o conteúdo; não medi o comando de restauração), PostgreSQL/MariaDB, repositórios grandes, restauração entre versões (backup 17 → restaurar 15 ou o inverso), a janela de inconsistência de um backup com o serviço ligado.

## 9. Federação (ForgeFed / ActivityPub)

Passo `08`. Fontes lidas: <https://forgejo.org/faq/> (resposta "What about forge federation?"), roadmap <https://codeberg.org/forgejo-contrib/federation/src/branch/main/FederationRoadmap.md> (commit `483894e3d7`, 2026-07-06; baixado e conferido igual ao da `main`) e as notas de release `release-notes-published/16.0.0.md` e `17.0.0.md` do repo `forgejo/forgejo`.

### 9.1 Medido

| Teste | Resultado (17.0.2 e 15.0.12, salvo quando indicado) |
|---|---|
| Instância A (federação **desligada**, padrão): `/.well-known/nodeinfo`, `/api/v1/nodeinfo`, webfinger, `/api/v1/activitypub/*` com `Accept: activity+json` | **404 em todas** |
| F1 e F2 (`[federation] ENABLED=true`): `/.well-known/nodeinfo`, `/api/v1/nodeinfo`, webfinger | 200; nodeinfo diz `"software":{"name":"forgejo"}`, `"protocols":["activitypub"]`, `openRegistrations: true` |
| Ator `Application` em `/api/v1/activitypub/actor` | 200 em F1 e em F2, com chave pública |
| F1 (assinatura HTTP exigida, padrão): `GET .../user-id/1`, `.../outbox`, `.../repository-id/1` sem assinatura | **400 `request signature verification failed`** |
| F2 (`SIGNATURE_ENFORCED=false`): os mesmos GET | 200; atores `Person` e `Repository` (o `Repository` declara o contexto `https://forgefed.org/ns`) |
| **Seguir um ator remoto: só 17.0.2** | a rota `POST /api/v1/user/activitypub/follow` existe (corpo `{"target": "<url do ator>"}`). `alice@localhost:3002` e `@alice@localhost:3002` → **406** (`invalid URI for request`); `http://localhost:3002/api/v1/activitypub/user-id/1` → **204** |
| **15.0.12** | a rota `/user/activitypub/follow` **não está no swagger**; **nenhuma tentativa de seguir por outro caminho foi feita** (a única tentativa foi `PUT /user/following/alice@localhost:3002` → 404 `user redirect does not exist`). As tabelas de federação ficaram vazias, mas isso é consequência de **nada ter sido tentado**, não evidência de que a 15.0.12 não segue |
| Efeito do follow na 17.0.2 (banco SQLite lido por `sqlite3` dentro do container) | F1: 1 linha em `federated_user` e 1 em `federation_host` (a `alice` de F2); F2: 1 linha em `federated_user_follower` (`followed_user_id=1`, `following_user_id=3`) e 1 em `federated_user`. Depois do follow, F1 gravou em `federated_user_activity` as notas de F2: R5, 1 linha ("alice opened issue alice/frepo#1"); R6, 2 linhas ("alice created a new repository: alice/frepo" e "alice opened issue alice/frepo#1"). Nos logs: `POST .../inbox` 204 em F1 (2 em R5, 3 em R6) e 202 em F2 |
| O que **não** apareceu | `GET /user/following` e `/users/alice/following` de F1 continuaram `[]`; o `outbox` de F2 tinha `totalItems: 0`; as tabelas `follow` e `following_repo` ficaram vazias |

O que isso permite afirmar: na 17.0.2, **duas instâncias Forgejo com federação ligada trocam o registro de seguidor e "notas" textuais de atividade**. A exigência de assinatura estava ligada só em F1 (F2 foi subida com `SIGNATURE_ENFORCED=false`): o sentido F1→F2 (follow, `202` em F2) foi aceito por uma instância que **não** exige assinatura; só o sentido F2→F1 (notas entregues no inbox de F1, `204`) foi aceito por uma instância que exige, e eu não inspecionei os cabeçalhos das requisições. Não permite afirmar que issue, PR, comentário ou commit atravessem instâncias: a nota é um HTML de uma linha ("opened issue …", "created a new repository: …"), não o objeto da issue. A medição foi entre **duas instâncias do mesmo software, em `localhost`, com `INSECURE_ALLOW_INVALID_HOSTS=true`** (necessário para falar com `localhost`); interoperabilidade com Mastodon ou outro software **não foi medida**.

### 9.2 Lido

- FAQ: "Federation is under active development, and is considered experimental. This is because many required features−notably moderation and access control−have not yet been developed. The Forgejo project reserves the right to make breaking changes to its federation components with no prior warning. Such changes may be 'backwards incompatible' and could result in the (sub-)domain used for your Forgejo instance to be 'burned'." (<https://forgejo.org/faq/>)
- Notas de release v16.0.0 (`release-notes-published/16.0.0.md`): "Allow forgejo users to follow remote users and display federated notes. This feature is still missing some some other basic features for 'production use': there is no moderation support, UI for following federated users, and federation is still limited to forgejo, Mastodon, and GoToSocial."
- Notas de release v17.0.0: itens "federation: protect against SSRF attacks" e "activitypub: restrict HTTP redirects".
- Roadmap: "Federated Star (done)"; "Federated Unstar", "Federated user activity following", "Federated repo search / discovery" em "wip"; "Following For Repositories", "Federated Notify", "Federated Mentions", "Federated Comments & Discussions" sem marca de feito; "Federated PRs: This will be one of our final steps after the groundwork is layed." **Contradição entre as fontes:** o roadmap (commit `483894e3d7`, 2026-07-06) ainda marca "Federated user activity following" como `wip`, e as notas da 16.0.0 listam "Federated user activity following" e "Allow forgejo users to follow remote users and display federated notes" como entregues na 16; o follow que medi na 17.0.2 corresponde ao segundo. Não concilio as duas fontes.
- A cheat sheet (<https://forgejo.org/docs/latest/admin/config-cheat-sheet/>), seção `[federation]`: "Warning Federation is under active development and is still considered experimental. Enabling it will forever make the domain Forgejo is running on unavailable for federation with other software." Padrões lidos: `ENABLED: false`, `SIGNATURE_ENFORCED: true` ("similar to Mastodon's AUTHORIZED_FETCH"). Os dois padrões batem com o medido (A: 404 em tudo; F1: 400 sem assinatura).

## 10. Login por identidade externa (OIDC) e integrações

Passo `09`.

### 10.1 Medido

- **Forgejo como provedor OIDC** (instância A, 17.0.2 e 15.0.12): `GET /.well-known/openid-configuration` → 200, `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`, `scopes_supported: [openid, profile, email, groups]`, `id_token_signing_alg_values_supported: [RS256]`, `code_challenge_methods_supported: [plain, S256]`.
- **Forgejo como consumidor OIDC** (instância C, com `ENABLE_AUTO_REGISTRATION=true`, fonte `idpA` registrada por `forgejo admin auth add-oauth`): o fluxo completo por `curl` (C redireciona para A; login de `alice` em A; tela de autorização; grant; callback em C) termina em `303 Location: /` e `GET /user/settings` em C devolve 200 (logada). A conta `alice` apareceu em C sem ter sido criada lá (`GET /admin/users` de C: `login: alice`, `email: alice@example.invalid`, `login_name: 2`, `source_id: 1`), isto é, **auto-registro na primeira entrada**. Funciona nas duas versões. (`forgejo admin auth add-oauth --provider openidConnect` com a URL de descoberta de A; o segredo e o client id do aplicativo OAuth são gerados no job e mascarados.)
- **Diferença medida entre as versões:** na 17.0.2 o redirecionamento de C para A leva `code_challenge` e `code_challenge_method` (PKCE); na 15.0.12 leva só `client_id, redirect_uri, response_type, scope, state`. Se A exige PKCE de clientes confidenciais **não foi medido**.
- O IdP foi **outro Forgejo**. **Nenhum IdP externo (TruthID, Keycloak, Google, etc.) foi testado**; o log da C só mostra que o fluxo OIDC padrão funciona entre duas instâncias.

### 10.2 Lido

- **Authorized Integrations** (autentica chamadas à API por JWT assinado por sistema externo: Forgejo Actions, GitHub Actions, GitLab CI/CD, AWS; "do not use any static long-lived credentials") — <https://forgejo.org/docs/latest/user/api/authorized-integrations/>. Não executei.
- **Mapeamento de grupos OIDC → equipes** (estático e dinâmico, claim `groups`) — <https://forgejo.org/docs/latest/admin/advanced/oidc-group-mappings/>. Não executei.
- **Remoção do OpenID 2.0** (distinto de OIDC e OAuth, que continuam): último release com suporte é o v18 (estável, EOL 2027-04-29) e, para a linha LTS, o v15 (EOL 2027-07-15); removido no v19, "scheduled for release 25 March 2027" segundo a notícia (a tabela de releases dá 25 de março de 2027 como corte da branch e 15 de abril de 2027 como lançamento do 19.0; não concilio as duas datas) — <https://forgejo.org/2026-11-removing-openid/> (2026-11-02).
- Webhook também com `X-Gitea-*`, `X-GitHub-*`, `X-Gogs-*`: **medido** (seção 7), compatível com consumidores escritos para esses nomes.

## 11. O que depende de servidor central

Passo `10`: instância E em rede Docker `--internal`.

Medido (as duas versões):
- A premissa foi confirmada antes: de dentro de E, `curl` para `example.com` e `codeberg.org` falha com "Could not resolve host" (`exit curl externo=6`).
- Mesmo sem rota para a internet, E sobe (`pronto em ~4s`), cria repositório, recebe clone/commit/push por HTTP, cria issue (`criar repo HTTP 201`, `push HTTP ok`, `criar issue HTTP 201`).
- As páginas servidas por E só referenciam hosts externos como link (`href`): `https://forgejo.org` e `https://codeberg.org`. Depois de 25 s ocioso o `grep` do log de E por `dial|lookup|timeout|no such host|unreachable|connection refused|update|check` só casou a linha do próprio healthcheck local (`healthcheck/check.go`).

Dependências que **não** vêm do runtime e que a medição não removeu:
- **Obter o software**: a imagem foi baixada de `codeberg.org` (as duas versões, 1ª tentativa); a doc de instalação (<https://forgejo.org/docs/latest/admin/installation/docker/>) diz "If codeberg.org cannot be accessed, you can replace every mention of codeberg.org with data.forgejo.org to use our mirror" (lido). O script tinha esse fallback e **não foi preciso**; não comparei os digests do espelho.
- Funcionalidades que por definição precisam de rede: migração do GitHub (medida, seção 7), mirror, webhook para fora, federação (seção 9), OIDC com IdP remoto, Actions que baixam ações (`DEFAULT_ACTIONS_URL`).
- É **um servidor por instância**: os dados vivem no `/data` dessa instância (seção 8). Replicação ou alta disponibilidade do Forgejo **não foram medidas nem lidas**.

## 12. Documentação, manutenção, governança, cadência de releases

Tudo lido, nada medido.

| Fato | Fonte |
|---|---|
| Releases estáveis trimestrais, em calendário fixo; cada versão tem data de corte, de lançamento e de fim de vida. Tabela lida: 7.0 (LTS) 2024-04-23 → EOL 2025-07-17; 11.0 (LTS) → EOL 2026-07-16; **15.0 (LTS), lançada 2026-04-16, EOL 2027-07-15**; 16.0 EOL 2026-10-29; **17.0, lançada 2026-10-15, EOL 2027-01-28**; 18.0 prevista 2027-01-14; **19.0 (LTS) prevista 2027-04-15, EOL 2028-07-13** | <https://forgejo.org/docs/latest/admin/release-schedule/> |
| Política: "Stable (latest release): receives full support, bugfixes and security fixes for three months, plus a two week window after the next stable release is made available. Long term support (LTS) (the version published the first quarter of every year): receives only critical bugfixes and security support for one year and three months." | <https://forgejo.org/docs/latest/admin/upgrade/> |
| Na data do registro, a página de releases mostra `v17.0.2` (2026-11-18, estável, suportada até 2027-01-28) e `v15.0.12` (2026-11-18, LTS, suportada até 2027-07-15). Linhas "discontinued": 16.x, 14.x, 13.x, … | <https://forgejo.org/releases/> |
| Aviso antecipado de releases de segurança por RSS do repo `security-announcements`; equipe de segurança em `security@forgejo.org` | páginas de releases e FAQ |
| Governança: "Forgejo's governance is collectively defined by its contributors"; os domínios estão sob a custódia do **Codeberg e.V.**, associação sem fins lucrativos registrada em Berlim; "Forgejo has not registered any trademarks"; "Forgejo's governance structures remain independent of Codeberg's"; financiamento por voluntários, doações, grants e funcionários cedidos | <https://forgejo.org/faq/> e <https://forgejo.org/docs/latest/contributor/governance/> |
| Decisão: "Anything else — the community together, with a facilitator…", via `DECISION-MAKING.md`; segurança decidida pela Security Team. A coluna "Review" do mesmo arquivo traz datas **vencidas** ("1 Feb 2024" nos três domínios); o arquivo não diz se foram revisadas, e não investiguei | <https://codeberg.org/forgejo/governance/src/branch/main/AGREEMENTS.md> |
| **Ritmo real de releases, medido em 2026-12-13 (P-07, Sessão 14)**: `GET codeberg.org/api/v1/repos/forgejo/forgejo/releases?limit=50&page=1..3` (129 releases no total, 3 `prerelease`, 0 `draft`; páginas 4 a 6 vazias). **Janela do Gitea (2025-11-22 a 2026-11-15, por `published_at`): 38 tags, 0 pré-lançamentos, em 21 datas distintas.** O Forgejo mantém várias linhas ao mesmo tempo (11.x, 13.x, 14.x, 15.x, 16.x, 17.x), e uma mesma data costuma publicar 2 ou 3 tags (patch da LTS e da estável); por isso "38 tags" não é comparável a "18 releases" do Gitea, que, pelas tags que `gitea.md` lista (`v1.25.x`, `v1.26.x`), vêm de poucas linhas (não conferi todas). **Só a linha 15 LTS (`v15.0.0` a `v15.0.11`): 12 tags desde 2026-04-16 (lançada), intervalos entre datas de 6 a 29 dias (11 intervalos).** Datas por mês (tags): jan 7, mar 2, abr 6, mai 2, jun 2, jul 7, ago 2, set 4, out 6; **fev e nov (até o dia 15) sem nenhuma**. Últimas na API: `v17.0.2` e `v15.0.12` (2026-11-18), `v17.0.3` e `v15.0.13` (2026-12-10). Calendário da tabela acima confere: `v15.0.0` em 2026-04-16, `v16.0.0` em 2026-07-16, `v17.0.0` em 2026-10-15. **Limites**: a janela é a do Gitea; contei `published_at` (fuso `+01:00`, corte por data); a contagem do lado do Gitea não foi refeita aqui (o texto de `gitea.md` não diz se `18` exclui pré-lançamentos além dos `-rc0` citados); o Codeberg é a fonte primária, não conferi o espelho do GitHub | medido, API do Codeberg, 2026-12-13 |
| **Avisos de segurança do Forgejo (contagem NÃO comparável com os 196 do Gitea)**: o repo `forgejo/security-announcements` tem 45 issues no total (`x-total-count`), 15 na janela (2025-11-22 a 2026-11-15): 14 anúncios de release de segurança (`Forgejo v15.0.7 and v16.0.3` etc., criados antes da tag nos exemplos que cruzei, por exemplo 2025-12-30 contra `v11.0.9` em 2026-01-08) e 1 `CVE-2026-20896: needs to be addressed manually in v15 LTS` (2026-07-15). Cada issue agrupa as correções de uma release; **não li os anúncios, então não sei quantos CVEs há por issue**. O Gitea usa a API de `security-advisories` do GitHub (1 aviso = 1 item); contar issues contra advisories compara unidades diferentes | medido (contagem) na API do Codeberg, 2026-12-13 |
| **Política sobre IA do upstream** (`AIAgreement.md`; versão lida = a da `main` de `forgejo/governance`; último commit `57bf0779be`, "clarify AI Agreement with respect to copyright", autor Mathieu Fenniak em 2026-03-07, committer em 2026-03-09; o texto original é de Gusted, commit `ef39917166` de 2025-09-14, e Gusted é o titular no cabeçalho SPDX do arquivo; autoria e datas lidas na API do Codeberg em 2026-12-07, fora do CI): "Forgejo does not accept works of authorship (code, documentation, etc.) either partially or completely generated by AI due to legal uncertainties"; comunicação em commits, PRs e issues não pode ser gerada por IA; usar IA geral para revisão é proibido; "agent mode"/"vibe coding" não é permitido; conteúdo feito com ajuda de IA tem de ser declarado | <https://codeberg.org/forgejo/governance/src/branch/main/AIAgreement.md> |
| Upgrade: o guia trata "Upgrade from Gitea"; o binário continua se chamando `gitea` em instalações vindas do Gitea | <https://forgejo.org/docs/latest/admin/upgrade/> e <https://forgejo.org/compare-to-gitea/> |
| Documentação do usuário e do admin organizada por <https://forgejo.org/docs/latest/> (instalação por Docker, `admin/command-line`, tokens e escopos, OAuth2 provider, permissões de repositório, AGit) | páginas baixadas e conferidas por título; **não li todas** |

A política de IA tem relevância direta só para quem **contribuir de volta ao Forgejo**; o trellis hoje trabalha com agentes de IA (commits "Co-Authored-By" no workspace). Não decido nada aqui: registro o texto do arquivo para a Etapa 2.

## 13. Onde o Forgejo difere do Gitea (só o medido ou lido)

Não medi o Gitea neste documento. Cada linha diz de onde sai. O PR #5 (`project/pesquisa/gitea.md`, branch `gitea`) mediu o Gitea 28.4.0; cito o que ele registra para comparação, **sem verificá-lo de novo**: licença `MIT` (`gh api repos/go-gitea/gitea`, 2026-12-07); `swagger.v1.json` com **342 caminhos** (Forgejo: 331 na 17.0.2 e 314 na 15.0.12, medidos aqui; a diferença de versão e de contagem não foi analisada); com `[federation] ENABLED=true`, `/.well-known/nodeinfo` responde 200 mas `/api/v1/nodeinfo` e `/api/v1/activitypub/user-id/1` respondem **501 `Not implemented`** (no Forgejo, medido aqui, esses endpoints respondem 200/400 com federação ligada). Isso **não** tira os rótulos de "afirmação do projeto" das linhas lidas na página de comparação do Forgejo.

| Diferença | Marcação |
|---|---|
| O sufixo `+gitea-1.22.0` aparece na versão reportada (`17.0.2+gitea-1.22.0`; `15.0.12+gitea-1.22.0`); **que seja "a versão do Gitea de que o Forgejo parte" é interpretação minha** (o log só mostra o sufixo) | medido (o sufixo, em `forgejo --version` e `/api/v1/version`); interpretação não verificada |
| API acessível também em `/api/forgejo/v1/version` | medido |
| Webhooks enviam cabeçalhos `X-Forgejo-*` **e** `X-Gitea-*`, `X-GitHub-*`, `X-Gogs-*` | medido |
| Licença: MIT até v8.0 e GPL-3.0-or-later a partir de v9.0 (seção 1). **Não conferi o `LICENSE` do Gitea nesta medição** | medido (Forgejo); Gitea não verificado |
| Origem: "created in October 2022 after a for profit company took over the Gitea project"; soft fork no início, "hard fork" desde início de 2024; não há cherry-pick do Forgejo para o Gitea (afirmação do projeto Forgejo) | lido, afirmação do projeto: <https://forgejo.org/compare-to-gitea/> |
| Gitea/for-profit, copyright assignment, "open core", advance notice só para clientes, ausência de testes ponta a ponta no Gitea, "no work in Gitea regarding forge federation (updated 13th December 2024)" | **afirmações do Forgejo sobre o Gitea** na mesma página; **não verifiquei nenhuma** |
| Federação: implementada no Forgejo (seção 9) | medido (Forgejo); o estado do Gitea não verificado |
| Actions, runners, Authorized Integrations, política de IA, calendário de releases | lido (seções 7, 10 e 12); sem comparação medida com o Gitea |

## 14. Limites desta medição

- **Interface web e experiência de contribuir pelo navegador**: não alcançáveis pelo CI. Só medi API REST, git por HTTP, páginas HTML baixadas por `curl` (login por formulário, listagem de hosts externos, textos). Nenhum JavaScript rodou.
- **Contribuir "de fora"**: só o que o servidor expõe a quem tem ou não tem conta (seções 3, 4 e 9). Contribuição sem conta por federação **não existe** na medição.
- **SSH**: o servidor SSH do Forgejo estava desligado; commit assinado por SSH de usuário **não ficou verificado** porque o POST de verificação da chave não funcionou no meu script (seção 6.2).
- **Actions**: nenhum runner, nenhum workflow executado.
- **Banco**: só SQLite; PostgreSQL e MariaDB não. **Escala e desempenho**: instâncias de poucos MB; nada medido sobre carga.
- **Federação**: duas instâncias do mesmo software em `localhost` com `INSECURE_ALLOW_INVALID_HOSTS=true`; sem Mastodon/GoToSocial; só 17.0.2 tem a rota de follow.
- **OIDC**: IdP = outro Forgejo, fluxo por `curl` (sem navegador); sem TruthID.
- **Upgrade 15 → 17** e **migração de Gitea para Forgejo**: não medidos.
- **Migração do GitHub**: repositório pequeno (5 e 6 PRs importados em R5 e R6; "0 issues" é inferência, ver seção 7; sem token); comentários e revisões não conferidos.
- **Restauração a partir do `dump.zip`**: não medida.
- **Segurança**: nenhum CVE, histórico de vulnerabilidades ou auditoria foi medido ou lido; só citei o canal de avisos.
- **Amostra**: uma execução por versão em cada run (R5 e R6 repetem o roteiro; as divergências entre elas estão no cabeçalho).
- **R1 a R4 foram rodadas intermediárias** (correções do roteiro e passos acrescentados): R1 tinha busca sem espera por indexação, merge sem espera (falhou na 15.0.12), `fsck` com código de saída errado, chave GPG "não cadastrada" gerada vazia, `follow` com corpo no formato errado e uma verificação de assinatura por endpoint inadequado; o log de R1 também imprimiu um `code=` OAuth já consumido de uma instância efêmera, que passei a mascarar a partir de R2. Os resultados citados aqui vêm das rodadas depois das correções (R5/R6); R1 a R4 ficam no PR #3 como registro.
- **Fila do GitHub Actions**: dois runs antigos do PR #3 (o `guard` `47900287136` e o `medicao-forgejo` `47900447015`, ambos do commit `3192f26550200a4ab2e4aa443a37072bcb0a068f`) ficaram parados em `queued` e não rodaram (a mensagem do commit afirma que houve uma queda geral do Actions; **isso não foi medido por mim**; o coordenador cancela esses runs); o `guard` do head atual do PR #3 (`5bfa546…`) está `SUCCESS`.

## 15. Tabela: item da SPEC → resultado → como foi obtido

Itens de `project/SPEC.md`, §7, Etapa 1.

| Item da SPEC | Resultado | Como foi obtido |
|---|---|---|
| Criar e clonar um repositório | Criar por API e por push-create (se ligado), clone anônimo e autenticado por HTTP funcionam; push anônimo recusado | **medido**, passos `02`, R5 |
| Abrir e revisar uma contribuição | Fork + PR + revisão com mudanças pedidas e aprovação + merge; AGit-flow; proteção de branch com aprovação obrigatória | **medido**, passo `03`, R5 |
| Gerenciar issues | Etiquetas, milestone, atribuição, comentário, busca, fechar por commit, linha do tempo; anônimo recusado | **medido**, passo `04`, R5 |
| Configurar permissões e identidades | `read`/`write` por colaborador; organização e equipe; admin bloqueado; repo privado invisível; e-mail visível a terceiros logados; identidade externa por OIDC (outro Forgejo como IdP) | **medido**, passos `05` e `09`, R5; IdP real/TruthID **não verificado** |
| Verificar assinaturas e histórico | GPG do usuário verifica por chave cadastrada; com e-mail de commit **sem conta** o `verified` continua `true` (o caso do e-mail de outra conta existente **não foi medido**); tag assinada verifica; branch exige commits verificados; servidor assina commits que ele mesmo gera (SSH); chave SSH do usuário: **verificação pela página não concluída** | **medido**, passos `06` e `07b`, R5 e R6; SSH do usuário **não verificado** |
| Fazer backup e recuperar os dados | Cópia de `/data` com serviço parado restaura a instância (mesmo `HEAD`, issues, PRs, chave GPG, webhook, `fsck` limpo); `forgejo dump` gera o zip; restauração do zip **não medida** | **medido**, passo `11`, R5; doc lida em <https://forgejo.org/docs/latest/admin/setup/backup/> |
| Avaliar a experiência de quem contribui de fora | Exige conta; contribuição federada ainda sem PR/issue no objeto; a experiência no navegador **não é alcançável pelo CI** | **medido** (parte de API) nos passos `03`, `04` e `08`; **lido** o roadmap; interface **não verificada** |
| Verificar quais recursos dependem de um servidor central | Núcleo funciona sem rota para a internet; a obtenção do software, migrações, mirror, federação, OIDC remoto e ações do Actions dependem de rede; cada instância é um servidor único | **medido**, passo `10`; **lido** a cheat sheet e a doc de instalação |
| Avaliar documentação | Doc oficial organizada por instalação, admin, usuário, contribuidor; só li as páginas citadas | **lido** (lista em "Documentação" na seção 12) |
| Avaliar manutenção | Calendário trimestral, política de LTS, versão estável e LTS publicadas em 2026-11-18 | **lido**, <https://forgejo.org/docs/latest/admin/release-schedule/> e <https://forgejo.org/releases/> |
| Avaliar licenciamento | MIT até v8.0; GPL-3.0-or-later desde v9.0 (v15 e v17 incluídas); implicações para o trellis **não verificadas** | **medido** (arquivos e hashes por tag, passo `00`) e **lido** (README, FAQ, AGREEMENTS) |
| Avaliar integrações | Webhooks (com cabeçalhos `X-Forgejo/Gitea/GitHub/Gogs`), API REST de 331 (17) ou 314 (15) caminhos, OIDC provedor e consumidor, migração do GitHub; Authorized Integrations e mapeamento de grupos OIDC **só lidos** | **medido** nos passos `07` e `09`; **lido** nas páginas citadas na seção 10 |
| (Pontos pendentes) Licença por versão com commit | ver seção 1 | **medido** |
| (Pontos pendentes) Federação na prática | ver seção 9: 17.0.2 troca seguidor e notas textuais entre duas instâncias; 15.0.12: rota de follow ausente do swagger e nenhuma tentativa por outro caminho; Gitea: ver seção 13 (medido no PR #5, não por mim) | **medido** + **lido** |
| (Pontos pendentes) Governança, cadência, LTS | ver seção 12 | **lido** |
