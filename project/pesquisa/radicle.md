# Pesquisa: Radicle (opção B, P2P)

Registro de investigação da Etapa 1 do `SPEC.md` (§7), para o Radicle. Este arquivo **só registra o que foi medido ou lido**. Não recomenda nem decide a base.

| Campo | Valor |
|---|---|
| Versão testada | Radicle **1.10.3** (`rad 1.10.3 (7e1cb406bb935c3de008d2171e8961f57b4336ea)`, binários `rad`, `radicle-node`, `git-remote-rad`) e `radicle-httpd` **0.31.0** (`11cf896b`) |
| Data | 2026-12-07 (UTC). Medição no CI entre 19:48 e 20:06 UTC; leituras de documentação e da API do GitHub no mesmo dia |
| Commit do repo trellis (base desta pesquisa) | `57c5bc49bd1af684fad3087a176cd2004839960f` (`origin/main`); este arquivo é o commit da ponta da branch `radicle` |
| Onde mediu | GitHub Actions, `ubuntu-24.04` (imagem `20261129.29.1`), `git 2.56.1`, `OpenSSH_9.6p1`, `jq 1.7`, 4 CPUs. Dois a seis nós `radicle-node` em `127.0.0.1` |
| Workflow de medição | `.github/workflows/medicao-radicle.yml`, **só** na branch descartável `mut/medicao-radicle` (PR rascunho #2, "NÃO MESCLAR"). Não existe nesta branch |

## Legenda

- **medido**: rodei no CI; cito o comando, um trecho da saída, o run e o `headSha`. A saída completa está no log do run, no passo `Medicao` (os grupos do log têm o nome entre colchetes, citado abaixo).
- **lido na doc**: li o texto na URL citada, em 2026-12-07; não rodei.
- **não verificado**: não consegui medir nem ler; o motivo vem junto.

Textos entre aspas em português são **tradução minha** do original em inglês (quando o original importa, ele vem junto). Os nomes de grupo do log (entre colchetes) são os do meu script e estão em português.

## Execuções do CI (as três de que este arquivo depende)

| Sigla | Run | `headSha` (commit da branch de medição) | Papel |
|---|---|---|---|
| R1 | `47903662486` | `591667c33310740d4a02ac048861aaab70c70e47` | 1ª rodada completa. Revelou lacunas do script (listadas em "Eventos") |
| R2 | `47905467251` | `ccd7043edb80d1910d2ef52c0c4e663095a1dfcd` | 2ª rodada, script corrigido. **Fonte principal dos fatos** |
| R3 | `47906439671` | `df6fbb40d8797c18b895b6c31c45167d9c227454` | 3ª rodada, só para diagnosticar a recuperação "só com a chave" (seção 9). Repetiu as demais fases |

Os três runs terminaram `completed / success` (o script roda com `set +e`, então os comandos que devolvem erro de propósito, como as recusas de permissão medidas, não derrubam o job; "success" não diz nada sobre o resultado de cada comando). Cada rodada gera chaves novas, então os NIDs mudam de uma rodada para outra. Os resultados que **não dependem de tempo** (recusas de permissão, quórum de delegados, falha sem peer, forjado=0) saíram iguais em R2 e R3; confere: `grep` no log por `not authorized`, `is not a delegate`, `Quorum`, `no candidate seeds`, `forjado no`.

---

## 1. Instalação e integridade do binário

| Fato | Classe | Comando e trecho | Fonte |
|---|---|---|---|
| O "ponteiro" oficial da última versão é 1.10.3, construída em 2026-09-08 09:26:27 UTC | medido | `curl https://files.radicle.dev/releases/latest/radicle.json` → `{"name":"rad","version":"1.10.3","commit":"7e1cb406bb935c3de008d2171e8961f57b4336ea","timestamp":"1788859587"}` (o timestamp convertido com `date -u -d @1788859587`) | R2, passo `Contexto` |
| O tarball oficial tem 10.532.568 bytes e o `sha256` publicado confere | medido | `sha256sum -c radicle-1.10.3-x86_64-unknown-linux-musl.tar.xz.sha256` → `…tar.xz: OK`; hash `3d78e3ffc17f9e6eca7fcd3acc439f2252060532eb457cf17f2747fed4cc6751` | R2, passo de instalação manual |
| A assinatura `.sig` é válida (`ssh-keygen -Y check-novalidate`, como na página de download) | medido | `Good "file" signature with ED25519 key SHA256:xX6bpr+AeF5G0wIvU8nLisgYRM6XjQVNJs3hkMGt+T0` | R2, idem |
| A impressão digital que assinou o 1.10.3 **não é uma das duas** listadas na página de download. As duas listadas são `SHA256:iTDjRHSIaoL8dpHbQ0mv+y0IQqPufGl2hQwk4TbXFlw` (cloudhead@radicle.dev) e `SHA256:vV38nW5eSWfTMITdAoMCBOFzEEr0bDMXjSWHpwrpsKY` (fintan@radicle.dev). A página diz que a saída deve trazer "o respectivo fingerprint da chave de assinatura da seção acima" | medido (saída) + lido na doc (página) | `ssh-keygen -Y verify -f signers -I radicle -n file -s …sig < …tar.xz` com as duas chaves da página → `Could not verify signature.` (exit 255). Página: https://radicle.dev/download, lida em 2026-12-07 | R2 / página |
| A chave que assinou é a que o `install.sh` oficial traz com o nome `LORENZ` (linha 11 do script). Conferi calculando `ssh-keygen -lf` sobre a chave que o log mostra em `install.sh`: `SHA256:xX6bpr+AeF5G0wIvU8nLisgYRM6XjQVNJs3hkMGt+T0`, igual à do log de verificação | medido (log) + calculado na VM | `grep -n 'ssh-ed25519' install.sh` → linhas 9 (`CLOUDHEAD`), 10 (`FINTAN`), 11 (`LORENZ`) | R2, passo `install.sh` |
| Controle negativo: 1 byte a mais no tarball falha a assinatura e o `sha256` | medido | `Signature verification failed: incorrect signature` (exit 255) e `bad.tar.xz: FAILED` (exit 1) | R2, instalação manual |
| O script oficial `curl https://radicle.dev/install \| sh -s -- --version=1.10.3` verifica a assinatura com as 3 chaves embutidas e instala os mesmos binários (mesmos `sha256` que a instalação manual) | medido | `Good "file" signature for radicle with ED25519 key SHA256:xX6bpr…`; `sha256sum` de `rad` (`dd5b1328572afd8cb93262b91855e10146f84239b2d1c0358da770bbd2a3290b`), `radicle-node` (`80442f886c21ee468cc9f1db6c725d6ab3c7b9268f4d473fb531e614e68b75e2`), `git-remote-rad` (`2fcc38866d4f851d2098cd6e954ab54b7692642172f3a8bdae794a350e160544`) iguais nos dois diretórios. `install.sh` tem sha256 `ce1780d132ed7d36d77231016802d9f5598dca2c2e9fc4123878044ba39dfd8d` | R2 |
| O tarball contém 3 binários (`rad` 23.912.416 bytes, `radicle-node` 8.584.416, `git-remote-rad` 6.713.440) e 5 páginas de manual; **não lista nenhum arquivo de licença** | medido | `tar -tJf …tar.xz` e `tar -tJf … \| grep -iE 'licen\|copying'` → `(nenhum arquivo de licenca listado no tarball)` | R2 |
| `rad` é um executável estático (musl) | medido | `file …/rad` → `ELF 64-bit LSB executable, x86-64, … statically linked, stripped` | R2 |
| `radicle-httpd 0.31.0`: `sha256` confere e a assinatura é válida contra a chave `SHA256:jJZfxIUsk9DWqnGVdjKJHR5VnuEOIjO5JOF/e/ZhLk8`; a chave que a página de download lista para o httpd (`SHA256:s/6EWLSAoeZWREZxj8vr6FtM6NaDjWhwsGB80eoaSzs`, rudolfs@osins.org) **não** verificou (exit 255). A página lê "Radicle HTTP Daemon 0.30.0", e o ponteiro `latest` do httpd (consulta de hoje) diz `0.31.0`, `commit 11cf896b`, `timestamp 1794214283` (2026-11-09 08:51:23 UTC) | medido + lido na doc | R2, grupo `[radicle-httpd] download, verificacao e execucao`; https://radicle.dev/download e `https://files.radicle.dev/releases/radicle-httpd/latest/radicle-httpd.json` | R2 / página |
| Requisitos declarados: Linux ou Unix, Git 2.34+, OpenSSH 9.1+ com `ssh-agent`. O FAQ diz que hoje só há suporte a Unix (Linux e macOS); o CHANGELOG 1.10.2 cita ajustes para Windows ao iniciar processos filhos | lido na doc | README do espelho no GitHub (branch padrão, lido em 2026-12-07, não fixado no commit da tag); https://radicle.dev/faq ; `CHANGELOG.md` da tag `7e1cb406` | |

Não verificado: instalação por `apt` (a página de download descreve um repositório `https://radicle.dev/apt`), por Nix, em macOS ou aarch64; só testei `x86_64-unknown-linux-musl`.

## 2. Maturidade (números, fonte, data de leitura)

Os números abaixo foram lidos em **2026-12-07**. O repositório de referência vive na rede Radicle; o que li é o **espelho no GitHub** (`radicle-dev/heartwood`), então contagens de commit e estrelas são do espelho e podem diferir do original.

| Dado | Valor | Fonte e método |
|---|---|---|
| Última versão publicada e idade | 1.10.3, `CHANGELOG` datado 2026-09-07, post do blog e carimbo de build 2026-09-08. Nenhuma versão nova até 2026-12-07 19:56 UTC (ponteiro `latest` = 1.10.3): 90 dias | `CHANGELOG.md` na tag `7e1cb406`; `radicle.json`; https://radicle.dev/2026/09/08/radicle-1.10.3.html |
| Cadência das versões finais (sem parênteses: data da tag anotada, lida na API `git/tags` do GitHub; entre parênteses: data de outra fonte) | 1.0.0 2024-09-10; 1.1.0 2024-12-05; 1.2.0 2025-06-02; 1.3.0 2025-08-12; 1.4.0 2025-09-03; 1.5.0 2025-09-29; 1.6.0 2026-01-07; 1.6.1 2026-01-21; 1.7.0 (2026-03-18); 1.7.1 (2026-03-20); 1.8.0 (2026-03-30); 1.9.0 (2026-05-19); 1.9.1 (2026-05-22); 1.10.0 (2026-08-05); 1.10.1 (2026-08-12); 1.10.2 (2026-08-26); 1.10.3 (2026-09-07) | O limite de requisições do GitHub estourou antes de eu ler as tags de 1.7.0 em diante. Datas entre parênteses: 1.7.0 a 1.8.0 do post de divulgação de 2026-03-30 (linha do tempo); 1.9.0 e 1.9.1 das datas nas URLs dos posts de radicle.dev (`/2026/05/19/` e `/2026/05/22/`; não abri esses posts); 1.10.x do `CHANGELOG.md` da tag `7e1cb406` |
| Versão 2.0 | O post do 1.10.0 diz que "o trabalho na próxima versão maior começou"; `refs/heads/master` passa a ser o desenvolvimento do Radicle 2 e os backports de manutenção vão para `refs/heads/releases/1` | https://radicle.dev/2026/08/05/radicle-1.10.0.html |
| Atividade recente no espelho | 80 commits desde 2026-09-08 (8 nomes de autor distintos); 8 commits desde 2026-11-07; commit mais novo em 2026-11-30 ("protocol: skip PoW work when target is zero"); `pushed_at` do espelho 2026-12-06; 280 estrelas | API do GitHub `commits?since=` na branch padrão do espelho (script `commits.py`, contagem por nome de autor do git, sem fundir pseudônimos). Autores com mais commits: Lorenz Leutgeb 46, Yorgos Saslis 11, Daniel Norman 8, Rūdolfs Ošiņš 6, Xeonacid 4, Alessio Caiazza 3. O post do 1.10.0 diz que `refs/heads/master` passa a ser o desenvolvimento do Radicle 2; não confirmei qual é a branch padrão do espelho nem separei o que é da linha 1.x |
| Contribuidores de uma versão | 1.10.0: "143 commits por 16 contribuidores" | https://radicle.dev/2026/08/05/radicle-1.10.0.html |
| Uso público declarado pelo projeto | "Em abril de 2026, os seeds públicos que operamos veem quase 8000 repositórios e mais de 600 nós online por semana", "provavelmente só um subconjunto"; "cerca de 12 pessoas" trabalhando; código atual "com quase 4 anos"; financiado por bolsas da Radworks | https://radicle.dev/faq (texto datado de abril de 2026, lido em 2026-12-07) |
| Política de segurança | `SECURITY.md` aceita relato por COB `xyz.radicle.issue` ou e-mail `security@radicle.dev`, com `age` opcional; adicionado ao espelho em 2026-11-29 | `SECURITY.md` do espelho; data pela API de commits do GitHub |
| Auditoria formal | O guia do usuário diz: "o código do Radicle ainda não passou por auditorias formais de segurança. Embora estejamos confiantes na sua segurança, podem existir vulnerabilidades não descobertas" (texto original: "Radicle's codebase hasn't yet undergone formal security audits. While we're confident in its security, undiscovered vulnerabilities may exist.") | https://radicle.dev/guides/user, lido em 2026-12-07 |

Não verificado: contagem de issues e patches abertos do próprio Heartwood na rede Radicle, tempo de resposta dos mantenedores, número de usuários além do que o FAQ afirma, e atividade nos canais de chat (Zulip).

## 3. Segurança declarada pelo projeto (lido na doc)

Isto não foi testado por mim, e afeta como o restante deve ser lido.

- **Rede sem criptografia nem autenticação**: post de 2026-09-23 diz que "o tráfego de rede entre nós não é criptografado nem autenticado" em **todas** as versões lançadas até então; a autenticação de peer no handshake "está quebrada e permite personificação"; a correção é incompatível no protocolo e "o lançamento será uma quebra de compatibilidade, com aumento da versão maior". Recomenda parar de usar repositórios privados. Os conteúdos de repositório continuam autenticados por *Signed References* contra alteração em trânsito; a preocupação principal citada é vazamento de informação. https://radicle.dev/2026/09/23/disclosure-of-vulnerability-in-network-protocol.html
- O guia do usuário diz: "embora repositórios privados sejam suportados, vulnerabilidades graves de segurança os tornam impróprios para uso hoje" (https://radicle.dev/guides/user); o FAQ diz o mesmo; o guia de protocolo removeu a seção "Transport Encryption & Privacy" por causa disso (https://radicle.dev/guides/protocol).
- **Ataque de repetição em Signed References**: divulgado em 2026-03-30; corrigido no 1.7.0 (2026-03-18), 1.7.1 e 1.8.0. https://radicle.dev/2026/03/30/disclosure-of-vulnerability-in-signed-references.html
- O guia do usuário também diz que o código "ainda não passou por auditorias formais de segurança" (https://radicle.dev/guides/user, seção sobre repositórios privados; texto original na seção 2).
- Os dados em repouso não são criptografados (guia de protocolo, seção Private Repositories).

Não medi nada disso. Os testes abaixo usam **repositórios públicos**; não toquei em repositórios privados.

---

## 4. Criar e clonar um repositório

| Fato | Classe | Comando e trecho | Fonte (R2) |
|---|---|---|---|
| `rad auth --alias alice` cria um par Ed25519, protegido por senha (aqui lida de `RAD_PASSPHRASE`), e funciona **sem** `ssh-agent` (só mostra a dica "install ssh-agent…"). Gera `keys/radicle` (modo 600), `keys/radicle.pub` (644), `config.json`, `node/{node.db,notifications.db,policies.db}`, `cobs/cache.db`, `storage/` | medido | `rad auth --alias alice` → `✓ Your Radicle DID is did:key:z6Mkmdy…`. Árvore do `RAD_HOME` e `stat -c "%a" keys/*` → `600 …/keys/radicle`, `644 …/keys/radicle.pub` | `[rad auth]`, `[arvore do RAD_HOME…]` |
| A chave privada está cifrada: senha errada recusa, senha certa abre | medido | `ssh-keygen -y -P senha-errada -f keys/radicle` → `incorrect passphrase supplied to decrypt private key`, exit 255; com a senha certa, exit 0 | `[chave privada protegida por senha?]` |
| Configuração padrão gravada pelo `rad auth` na 1.10.3: `network: "main"`, `peers: {"type":"dynamic"}`, `listen: []`, `connect: []`, `preferredSeeds: []`, `seedingPolicy.default: "block"`, `publicExplorer: "https://radicle.network/nodes/$host/$rid$path"` | medido | `cat $RAD_HOME/config.json` | `[config.json gravado pelo rad auth…]` |
| Nó em loopback: configurei `network: "test"`, `peers: {"type":"static"}`, `listen`, `connect` e `preferredSeeds: []` com `jq`. Três nós conectaram em malha completa em ~9 s. `rad node start` devolve na hora (`Node started. (Process ID: …)`) e o nó passa a responder em ~1 s | medido | `rad node status` → alice com bob `✓ ↘ 9.249 second(s)` e carol `✓ ↘ 8.249 second(s)` | `[rad node status]` |
| `rad init` num repositório git com 1 commit cria o repositório e o anuncia: `Repository demo created.`, RID `rad:z2WTzpWKr8ZZbsdbEkhsi6EMJ4QFB`, `Repository successfully announced to the network.` Durou ~5 s (19:56:50 a 19:56:55) | medido | `rad init --name demo --description "repositorio de medicao" --public --no-confirm -v` | `[rad init (publico)]` |
| O documento de identidade inicial tem 1 delegado (o criador) e limiar 1; o escopo padrão do `rad init` é `all` e a política de seed do criador é `allow all` | medido | `rad inspect --identity` → `"delegates": ["did:key:z6Mkmdy…"], "threshold": 1`; `rad init --help` → `--scope … [default: all]`; `rad seed` → `allow all` | `[rad inspect --identity]`, `[rad init --help]`, `[rad seed (politicas)]` |
| `rad clone` de um nó conectado funciona na primeira tentativa: cria o checkout, adiciona o remote do delegado e deixa política de seed com escopo `followed` | medido | bob: `✓ Seeding policy updated for rad:z2WT… with scope 'followed'` … `✓ Repository successfully cloned under …/bob/demo/` | `[rad clone com tentativas] (bob)` |
| `git remote -v` no clone mostra dois remotes: `alice@<NID>` (o delegado) e `rad`, cujo push vai para o namespace **do próprio clonador** (`rad://RID/<NID do bob> (push)`) | medido | `git remote -v` no checkout do bob | `[bob: estado do checkout]` |
| Fluxo de "nó sem nenhum peer configurado": `rad clone` falha; depois de `rad node connect <NID>@127.0.0.1:8776` o clone funciona | medido | dave: `✗ Error: fetch: no candidate seeds were found to fetch from`; depois do connect: `✓ Repository successfully cloned` (reproduzido em R3) | `[dave (nenhum peer configurado)…]`, `[dave: conecta manualmente]` |
| O comando `rad init` aceita `--private`, `--setup-signing` (configura a chave Radicle como chave de assinatura do repo) e `--no-seed` | lido (`--help`) | `rad init --help` | `[rad init --help]` |

Não verificado: `rad init --private` e o fluxo de repositório privado; `rad init --setup-signing`; clonagem com a rede pública (`network: main`, seeds `iris`/`rosa`).

## 5. Contribuições (patches) e revisão

| Fato | Classe | Comando e trecho | Fonte (R2) |
|---|---|---|---|
| Quem não é delegado abre um patch com `git push rad HEAD:refs/patches` | medido | bob: `Patch c6ffeec9bd0847d89488dbccb81e89f4eb9db0a0 opened` … `✓ Synced with 1 seed(s)` … ` * [new reference] HEAD -> refs/patches` | `[bob: abre patch…]` |
| A alice viu o patch do bob em ≤ 15 s **antes** de seguir o bob (o escopo do repo dela é `all`) | medido | `rad patch list` na alice, 15 s depois: `c6ffeec Add CONTRIB bob z6MkkbG…vy3vvCu … 15 seconds ago` | `[alice: rad patch list ANTES de seguir o bob]` |
| Revisão: a alice rejeita com texto (`--reject --message`), o bob corrige e atualiza o patch com `git commit --amend` + `git push --force`, o que cria a **revisão 2** (`Patch c6ffeec updated to revision b222990…`); a rejeição fica na revisão 1 e a alice aceita a revisão 2 depois de um comentário | medido | `rad patch review … --reject --message "Ajuste o texto"` → `✓ Patch c6ffeec rejected`; `rad patch show` na alice lista `● Revision c6ffeec … ✗ rejected by alice` e `↑ Revision b222990 … ✓ accepted by alice` | `[alice: pede mudancas…]`, `[bob: ve a revisao e atualiza o patch…]`, `[alice: comenta e aprova o patch]` |
| Merge feito por delegada: `rad patch checkout`, `git merge --ff-only`, `git push rad main`; o patch passa a `merged` e a referência canônica `refs/heads/main` é atualizada | medido | `✓ Patch c6ffeec9… merged`, `✓ Canonical reference refs/heads/main updated to target commit 22ea42c18fab138fc744f8b31f7a4374d0ca873e`; `rad patch list --merged` mostra `✓ c6ffeec Add CONTRIB … ✓` | `[alice: checkout do patch, merge e push na main]`, `[alice: patches mesclados]` |
| O autor vê o resultado: `rad sync --fetch` + `git pull` trouxe o commit mesclado; `rad patch list --merged` no bob lista o patch | medido | `Fast-forward … CONTRIB.md (2 linhas acrescentadas)`; `rad patch list --merged` → `✓ c6ffeec Add CONTRIB … ✓ 22ea42c` | `[bob: sync e pull da main]` |
| O log de operações do patch (`rad cob log --object <patch> --type xyz.radicle.patch --repo <rid>`) lista cada operação com autor (NID), data e conteúdo: `revision` (bob), `review` com `verdict: reject` e `summary` (alice), `revision` v2, `revision.comment`, `review` com `verdict: accept`, `merge` | medido | trecho: `author z6MkkbGV…` (revisão), `"type": "review", … "verdict": "reject"`, `"type": "merge"` | `[rad cob log do patch…]` |

Observação: a espera por `revised\|updated` do meu script não casou (a revisão 2 apareceu como `↑ Revision b222990`); foi só o padrão do script, não uma falha do produto. O `rad patch show` já tinha a revisão 2 quando o script olhou.

Não verificado: revisão por hunk (`rad patch review` com `--patch`), `rad patch` com vários revisores e com conflitos, patches em repositórios com muitas ramificações.

## 6. Issues

| Fato | Classe | Comando e trecho | Fonte (R2) |
|---|---|---|---|
| Abrir, comentar, atribuir, rotular e fechar issues entre dois nós funciona; o comentário do bob apareceu na alice em ≤ 1 s | medido | `rad issue open`, `rad issue comment`, `rad issue assign <id> --add <DID>`, `rad issue label <id> --add bug`, `rad issue state <id> --closed` → `✓ Issue b1591af is now closed`; `Assignees z6MkkbG…vy3vvCu`, `Labels bug` | `[alice: abre issue]` … `[alice: atribui ao bob, rotula e fecha]` |
| Quem não é delegado também **abre** issue própria, e a alice a vê | medido | bob `rad issue open --title "Issue do bob"`; alice `rad issue list` mostra `93b4cec Issue do bob bob` | `[bob: abre a propria issue]`, `[alice: issue do bob aparece]` |
| Quem não é delegado **não fecha** a issue de outro: o erro é local, e a issue da alice continua aberta depois de `rad sync --fetch` | medido | bob: `✗ Error: store: update error: z6MkkbGV… not authorized to apply Lifecycle { state: Closed { reason: Other } }`; alice `Status open` | `[bob tenta fechar a issue da alice]`, `[alice: sync e estado da issue 2…]` |
| Issues e patches são armazenados como objetos colaborativos (COBs) sob as refs `refs/cobs/xyz.radicle.issue/<id>` e `…/xyz.radicle.patch/<id>`, dentro do git | medido | `rad inspect --refs` → `cobs ├── xyz.radicle.issue …  └── xyz.radicle.patch …` | `[alice: rad inspect --refs…]` |

Não verificado: busca e filtros, reações e *embeds*, edição de issue de terceiros (só testei o fechamento), notificações (`rad inbox`).

## 7. Permissões e identidades (DIDs, delegados)

| Fato | Classe | Comando e trecho | Fonte |
|---|---|---|---|
| Identidade = chave Ed25519. O DID é `did:key:<NID>`; criar a identidade não exige e-mail, conta nem servidor | medido (DID) + lido (sem permissão) | `rad self --did` → `did:key:z6Mkmdy…`; "a criação não exige permissão, coordenação nem e-mail" em https://radicle.dev/guides/protocol | R2 / página |
| Não delegado não altera o documento de identidade | medido | bob: `rad id update --title "bob tenta" --description x --visibility private --no-confirm` → `✗ Error: did:key:z6MkkbGV… is not a delegate, and only delegates are allowed to create a revision` (reproduzido com a alice3 em R2 e R3) | R2 `[bob tenta alterar o documento de identidade…]` |
| `git push rad main` de um não delegado vai para o **namespace dele** e não muda a `main` canônica | medido | bob: `* [new branch] main -> main` sob `rad://…/z6MkkbG…`; na alice, `git ls-remote rad` segue `22ea42c… refs/heads/main` (canônica) | `[bob empurra commit…]`, `[alice: a main canonica mudou?…]` |
| Adicionar delegado: com 1 delegado, a revisão "Add carol" fica `accepted` na hora (quórum "yes") e passa a listar os dois | medido | `rad id update --title "Add carol" --description "" --delegate did:key:z6MkiRAL… --no-confirm` → `State accepted`, `Quorum yes`; `rad inspect --delegates` → `(alice)` e `(carol)` | `[alice: adiciona carol como delegada (limiar 1)]` |
| A carol **não** via a delegação sem sincronizar: 20 s depois, `rad inspect --delegates` na carol ainda listava só a alice; após `rad sync --fetch` listou as duas. Sem sincronizar, a tentativa de a carol propor algo falhou em R1 com `failed to verify delegates … the threshold of 1 delegates cannot be met.. fatal: refusing to update identity document`. O `rad id update` da alice não imprimiu "Synced" | medido | R2 `[carol (sem rodar rad sync): ve a carol como delegada?]` (`achou=no apos ~20s`) e `[carol: rad sync --fetch e delegados]`; R1 `[carol (limiar 1, 2 delegados): remove a alice sozinha…]` | R1 / R2 |
| **Com 2 delegados e limiar 1, a carol sozinha não conseguiu remover a alice**: a revisão "Remove alice" ficou `active`, `Quorum no`, com o voto da carol `✓` e o da alice `?`. A alice, delegada, continuou a empurrar na `main` canônica (`Canonical reference … updated to target commit 984e580…`) e ainda abriu uma revisão concorrente (`rad id update … --visibility private`) que também ficou `active`, `Quorum no`. O texto do CHANGELOG 1.10.0 diz que uma revisão do documento é "aceita por uma maioria dos delegados"; a conta exata (maioria de 2 = 2) é leitura minha desse texto, não conferida no código | medido + lido | `rad id update --title "Remove alice" --description "alice perdeu a chave" --rescind did:key:z6Mkmdy… --no-confirm` → `State active`, `Quorum no`, `✓ …carol (you)`, `? …alice`. CHANGELOG da tag `7e1cb406`, seção 1.10.0 ("Accepted: the revision was accepted by a majority of delegates") | R2 `[carol (limiar 1, 2 delegados)…]`, `[alice (removida)…]` (o rótulo "removida" do meu script está errado: a alice **não** foi removida) |
| Limiar 2 com 2 delegados: um commit só da alice **não** move a `main` canônica; depois que a carol empurra o mesmo commit, a canônica passa a ele | medido | `rad id update … --delegate <carol> --threshold 2` → `State accepted, Quorum yes`; `git push rad main` da alice → `git ls-remote rad` segue `213976c…`; carol: `Canonical reference refs/heads/main updated to target commit 0795a7f…` e `git ls-remote rad` na alice → `0795a7f…` | R2 `[alice: novo commit e push na main (so ela empurra)]`, `[carol: alinha a main dela com a da alice e empurra]`, `[alice: ls-remote depois que as duas empurraram]` |
| Com limiar 2, a carol sozinha propondo `--rescind <alice> --threshold 1`: `State active`, `Quorum no`. Isto é, a perda da chave de 1 dos 2 delegados deixou o repositório sem caminho de mudança do documento **neste teste de 2 delegados** | medido | `rad id list` na carol: `7231f86 Remove alice carol (you) active` | R2 `[carol sozinha tenta remover a alice com limiar 2]` |
| Escopos de seguir (`rad follow`, política `scope: all\|followed`) e política de seed (`rad seed`) controlam quais namespaces cada nó replica | lido (`--help`) + medido parcialmente | `rad clone --help` lista `--scope <all\|followed>`; no teste, o clone gera `scope 'followed'` e o `rad init` gera `all` | R2 |

Não verificado: 3 ou mais delegados (se a perda de um deles é recuperável por maioria dos outros); `rad id` com `--redact`/voto contrário; delegados em máquinas diferentes na rede pública; revogação de um nó (`rad block`).

## 8. Verificar assinaturas e histórico

| Fato | Classe | Comando e trecho | Fonte |
|---|---|---|---|
| Cada namespace tem refs `rad/sigrefs` e `rad/root`; `rad inspect --sigrefs` lista, por NID, um commit e a palavra `parent` (o comando não rotula as colunas; a leitura "commit das sigrefs" e "nível de recurso `parent`" é minha, pela semelhança com a opção `--signed-refs-feature-level parent` de `rad clone`) | medido | `rad inspect --sigrefs` → `z6MkkbGV… cbd5a074… parent` e `z6Mkmdy… 4c5b514b… parent` | R2 `[rad inspect --sigrefs]` |
| `--signed-refs-feature-level parent\|root\|none` existe em `rad clone`; o texto do `--help` diz que `parent` impede ataques de "graft" e de repetição, e que `root` e `none` não devem ser usados sem confiar no nó | lido (`--help`) | `rad clone --help` | R2 `[rad clone --help]` |
| O `rad cob log` mostra autoria (NID) e conteúdo de cada operação; **este comando não imprime se a assinatura de cada operação foi verificada** | medido (o que mostra) | ver seção 5 | R2 |
| A chave Radicle assina commits git com `gpg.format=ssh`, `user.signingKey="key::<pública>"` e um `ssh-agent` com a chave carregada (carreguei com `SSH_ASKPASS`): commit assinado → `Good "git" signature for alice@example.invalid …` (`verify-commit` exit 0); commit sem assinatura → exit 1; commit assinado pela chave do bob mas com o principal da alice → `No principal matched.` exit 1 | medido | `git commit -S`, `git verify-commit HEAD` | R2 `[assinatura de commit com a chave do Radicle]` |
| Nó que serve dados adulterados: parei o nó da cópia restaurada, troquei a ref da alice em `storage/…/refs/namespaces/<alice>/refs/heads/main` por um commit forjado (`52dd5534…`, que **não** está nas sigrefs) e subi o nó. Um nó novo (eve) clonou desse nó: o clone mostra só os commits assinados (`a98521c`, `22ea42c`, `4cfc5f4`), `forjado no checkout: 0`, `forjado no storage da eve: 0`, `ref da alice no storage da eve: a98521cd…` (a assinada). O log do nó adulterado confirma que a eve buscou dele (`Peer z6Mkind… fetched rad:z2WT… from us successfully`). O log não imprime o motivo de o forjado não ter chegado; quem o descartou (serviço do nó adulterado, ou a verificação da eve) **não foi determinado** | medido (efeito); mecanismo não verificado | `git --git-dir=$SD update-ref refs/namespaces/$NID_A/refs/heads/main $forged`; eve `rad clone` → `✓ Target met: 1 seed(s)`; reproduzido em R3 (`a2ba43b1…` forjado, eve fica em `ce821b9…`) | R2 `[adultera o storage…]`, `[eve: o commit forjado chegou?…]`; R3 mesmo grupo |
| O guia do protocolo diz que repositórios são "auto-certificáveis" e que o RID é derivado de forma determinística da versão inicial do documento de identidade (um digest SHA-1 do `git hash-object`, codificado em base58-btc com prefixo `rad:`), por isso o documento pode mudar e o RID continua o mesmo; o FAQ diz que o Radicle verifica, pelo documento de identidade, que o `HEAD` foi assinado por um mantenedor atual | lido na doc | https://radicle.dev/guides/protocol ; https://radicle.dev/faq | |

Não verificado: a rejeição do commit forjado nos logs do nó; adulteração dos objetos (e não só da ref); adulteração dos COBs; `rad inspect --refs` para detectar divergência.

## 9. Backup e recuperação

O que é "a chave": o par `keys/radicle` (privada, cifrada por senha) e `keys/radicle.pub`, dentro do `RAD_HOME`. O NID e o DID derivam da chave pública (medido: seção 7). O guia rápido diz: "Sua senha e chave privada não podem ser recuperadas se perdidas. Perder o acesso à sua chave significa perder sua identidade e os repositórios associados"; o guia também diz que o Radicle "não suporta hoje usar uma identidade em vários dispositivos, nem rotacionar chaves" (https://radicle.dev/guides/quick-start; FAQ: "cada dispositivo precisa de uma identidade Radicle única"; guia de protocolo: "se perdida ou comprometida, será preciso gerar uma nova identidade de nó").

| Fato | Classe | Comando e trecho | Fonte |
|---|---|---|---|
| Backup do `RAD_HOME` inteiro com o nó parado: um `tar` de 62.778 bytes (R2) com `cobs` 3 entradas, `config.json` 1, `keys` 3, `node` 6, `storage` 278 | medido | `rad node stop`; `tar -C "$RAD_HOME" -czf alice-backup.tgz .` | R2 `[backup completo do RAD_HOME]`, `[conteudo do backup…]` |
| Restaurar o backup em outro diretório e subir o nó: mesmo NID/DID, mesmos repositórios, patches e issues, e consegue empurrar commit novo (`Canonical reference … updated`), que o bob recebeu em ≤ 1 s | medido | `rad self` → `DID did:key:z6Mkmdy…` (igual); `rad ls` lista `demo`, `demo2`, `demo3`; `rad patch list --all`, `rad issue list --all`; push → `a98521c` e o bob: `+ 12864d4...a98521c main -> rad/main (forced update)` | R2 `[restaurado: …]`, `[bob: ve o commit pos-restauracao]` |
| **Só a chave** (cópia de `keys/` e `config.json`, sem `storage`), recuperando pela rede: em R2 e R3, ao subir o nó, as conexões de saída para bob e carol foram abertas e **fechadas na hora** (`Disconnected … (connection reset)`) e o `rad clone` falhou 3 vezes com `no candidate seeds were found to fetch from`; com `--seed <bob>` falhou com `Could not connect. No addresses known` (R2) | medido | R2: `Connected to … (127.0.0.1:8777) (Outbound)` e `Disconnected from … (connection reset)` no mesmo instante; R3: idem às 20:04:49 | R2 `[so a chave: rad node status…]`, `[rad clone com tentativas] (alice-keyonly)`; R3 `[so a chave: rad node status (conectou em bob e carol?)]` |
| **Controle (R3)**: uma **cópia completa** do mesmo backup (com `storage`), restaurada de novo e iniciada sob as mesmas condições, também ficou **0 conexões ativas em 40 s** (`✗ ↗` para bob e carol). Ou seja, a falha não é de "só a chave" | medido | `rad node status \| grep -c "✓   [↗↘]"` → `0`, `[achou=no apos ~40s]` | R3 `[controle (copia completa): conecta em bob e carol]` |
| **Diagnóstico (R3)**: às 20:04:53, `rad node status` em bob e em carol listava o NID da alice como conectado (`✓ ↘ 1.42 minute(s)`, ou seja, desde ~20:03:28) e o fim do log tinha 7 linhas `Closing conflicting session with z6Mkn8h5…` (às 20:03:43, :51, 20:04:07, :21, :25, :33, :49). O horário de 20:03:28 é o de início do nó `alice-restored` (`rad node start`), que eu parei com `rad node stop` às 20:03:39; a identificação "a sessão listada é a do `alice-restored`" é por esse horário, não por um campo do log. **Por que a sessão antiga continuava listada depois do `rad node stop` não foi determinado** | medido (sintomas); causa não verificada | `rad node status` em bob e carol (que imprime o fim do log do nó) | R3 `[bob: rad node status (log do lado de bob…)]`, `[carol: rad node status (log do lado de carol)]` |
| Com `rad node connect <bob NID>@127.0.0.1:8777` no nó "só com a chave" (20:04:53.625), bob e carol aparecem conectados a ele, ambos `Inbound` (`Connected to … (Inbound)` às 20:04:58.310 e 20:04:58.379), ~4,7 s depois do comando; o `rad clone` funcionou na 1ª tentativa (`found 2 potential seed(s)`), `rad inspect --delegates` listou o DID da alice, `rad patch list --all` listou o patch mesclado, e o `git push rad main` atualizou a `main` canônica (`Canonical reference refs/heads/main updated to target commit 4a26263…`, `Synced with 1 seed(s)`) | medido | `rad node connect …` e `rad clone` | R3 `[so a chave: conecta manualmente em bob]`, `[rad clone com tentativas] (alice-keyonly)`, `[so a chave: delegados, patches e push de novo commit]` |
| Chave perdida = identidade nova: uma identidade nova (alice3) clona como qualquer pessoa de fora, **não** é delegada (`rad id update` recusado: `is not a delegate…`), e o push dela vai para o namespace próprio (`* [new branch] main -> main` sob `z6MkqP4n…`, o NID da alice3 em R2); a `main` canônica vista pelo bob **não** mudou (`a98521c`) | medido | alice3: `rad auth --alias alice3`, `rad clone`, `rad id update …`, `git push rad main`; bob: `git ls-remote rad` → `a98521c… refs/heads/main` | R2 `[alice3 …]`, `[bob: a main canonica nao deve conter o commit da alice3]` |

Observações:

- A recuperação só com a chave foi testada com `config.json` copiado junto (o alias `alice` vem de lá). **Só `keys/` sem `config.json` não foi testado.**
- Os nós bob e carol seguiam rodando durante a recuperação: é uma condição do meu teste, não uma conclusão sobre como a rede pública se comporta.
- Em R3, o `rad sync --fetch` do bob no passo da alice3 (20:05:25 a 20:05:55) terminou com `✗ Error: timed out reading from control socket`. Não diagnostiquei. Para a conclusão sobre a alice3 usei o R2, onde o mesmo passo buscou da alice3 e terminou com `Target not met … peer disconnected: connection reset` do nó da alice parado, e a `main` canônica ficou em `a98521c`.

Não verificado: quanto tempo uma sessão antiga leva para expirar sem intervenção; recuperação com uma cópia **antiga** do storage; backup com o nó rodando (fiz com o nó parado); migração para outra máquina com peers reais; como proteger o arquivo de backup (ele inclui `keys/radicle`, cifrada por senha, mas não avaliei o armazenamento do backup).

---

## 10. Experiência de quem contribui de fora

Do que foi medido (bob, sem ser delegado): precisa instalar `rad` (binário estático), criar identidade com `rad auth` (senha), subir um nó (`rad node start`), conhecer pelo menos um nó/seed alcançável, `rad clone <RID>`, trabalhar com `git` normal e abrir o patch com `git push rad HEAD:refs/patches`. Não precisou de conta, e-mail ou aprovação prévia para abrir patch e issue (seções 5 e 6).

| Fato | Classe | Fonte |
|---|---|---|
| Sem nenhum peer conhecido, o clone falha (`no candidate seeds were found to fetch from`); o contribuidor precisa de um endereço de nó/seed (na rede `main`, o cliente traz endereços de dois nós de bootstrap, ver seção 11) | medido (falha) + lido (bootstrap) | R2 `[dave …]`; https://radicle.dev/guides/protocol |
| Um repositório pode ser lido por `git clone` comum, sem `rad`, passando pelo `radicle-httpd`: `git clone http://127.0.0.1:8080/<RID sem rad:>.git` funcionou; o `git push` pelo mesmo HTTP devolveu `503` (`service 'git-receive-pack' not available`) | medido | R2 `[radicle-httpd] …` (`git clone http exit=0`, `git push http exit=128`, `The requested URL returned error: 503`) |
| O contribuidor precisa rodar um nó: "Sim. O nó é parte essencial do que torna o Radicle soberano; não precisa ficar sempre ligado" | lido na doc | https://radicle.dev/faq |
| Cada pessoa precisa de **uma identidade por dispositivo**; não há uma identidade em vários dispositivos nem rotação de chaves (hoje) | lido na doc | https://radicle.dev/guides/quick-start ; https://radicle.dev/faq |
| Há aplicativo gráfico (Radicle Desktop), que **não** roda o nó por você e conversa com o seu nó existente; extensão do VS Code feita pela comunidade; o Heartwood aceita contribuição por patch Radicle, com DCO (`git commit -s`) para contribuições grandes | lido na doc | https://radicle.dev/2025/06/13/radicle-desktop.html ; FAQ ; `CONTRIBUTING.md` do espelho |
| Contribuir **pelo navegador**, sem instalar o `rad`: não encontrei na documentação que li um fluxo de escrita pelo navegador. O post de mudança de domínio descreve o explorador (`radicle.network`) como a instância pública do Radicle Explorer, para "dar uma vista sobre o máximo de repositórios possível" (original: "to provide a view onto as many repositories as possible"); o texto não diz se ele aceita escrita | não verificado (o CI não alcança o explorador público); a descrição é lida na doc | https://radicle.dev/2026/04/23/domain-move.html |

## 11. O que depende de servidor central (ou de infraestrutura mantida pelo projeto)

| Item | Classe | Fato / fonte |
|---|---|---|
| Descoberta de peers na rede `main` | lido na doc | O cliente de referência vem configurado com dois nós de bootstrap, `iris.radicle.network` e `rosa.radicle.network`, "mantidos pela equipe Radicle", usados quando a lista de endereços está vazia (https://radicle.dev/guides/protocol, seção "Bootstrap Nodes") |
| Em 1.10.3 a configuração padrão gerada pelo `rad auth` vem com `preferredSeeds: []` | medido (config) + lido (changelog) | R2 `[config.json gravado pelo rad auth…]`; CHANGELOG 1.10.3: "`preferredSeeds` is not populated by default anymore" |
| Nó que roda **sem nenhum peer configurado** não acha o repositório | medido + lido no código | R2 `[dave…]`: o clone só funcionou depois de `rad node connect`. No código da tag `7e1cb406`, `crates/radicle/src/node/config.rs`, `Network::bootstrap()` devolve `iris.radicle.network` e `rosa.radicle.network` para `Network::Main` (o padrão) e uma lista vazia para `Network::Test` (a que usei) |
| Disponibilidade dos dados | lido na doc | O repositório fica acessível "enquanto ao menos um nó o semeie"; "uma rede P2P sem seed nodes é viável, mas impraticável" porque nós de usuário entram e saem; seeds são servidores sempre ligados com IP público (https://radicle.dev/guides/seeder) |
| Pares atrás de NAT | lido na doc | "O Radicle depende hoje de seed nodes para servir dados a pares atrás de NAT; um protocolo de *hole punching* está em desenvolvimento" (https://radicle.dev/faq) |
| Serviço de nós hospedados | lido na doc | `radicle.garden` oferece nós sempre ligados, "não substitui seu nó local, que você usa para assinar" (https://radicle.dev/2026/06/02/announcing-radicle-garden.html) |
| Explorador web público e domínios | lido na doc | Mantidos pela equipe: `radicle.network` (explorador) e `radicle.dev` (conteúdo). O post de 2026-04-23 conta que `radicle.xyz` não resolvia em provedores (Swisscom, Telenor, Virgin Media) em 2025-10, entrou em listas de bloqueio, e que o projeto separou os domínios; o mesmo post diz que o projeto já bloqueou nós e repositórios em `iris`/`rosa` (https://radicle.dev/2026/04/23/domain-move.html). Config padrão aponta `publicExplorer` para `https://radicle.network/…` (medido, R2) |
| Interface web própria | medido (parte local) | `radicle-httpd 0.31.0` roda localmente, sem rede externa: `GET /api/v1` → 200; `GET /api/v1/node` → 200 (mostra `agent: /radicle:1.10.3/`, `network: test`); `GET /api/v1/stats` → `{"repos":{"total":3}}`; `GET /api/v1/repos/<rid>` → metadados, delegados, `threshold`, `visibility`, `seeding`; `…/patches`, `…/issues`, `…/commits` → 200. `GET /api/v1/repos` devolveu `[]` apesar de `stats` dizer 3 repositórios (não investiguei por quê). Rodando com `--listen 127.0.0.1:8080` (padrão `0.0.0.0:8080`). `POST /api/v1/repos/<rid>/issues` → 405 (R2 `[radicle-httpd] …`) |
| Servidor de CI | lido na doc | O CI do Radicle usa um "broker" (`cib`) que escuta eventos do **seu** nó e chama um "adaptador" (local, contêiner, GitHub Actions, Woodpecker, outros); o operador do nó decide em quais repositórios roda CI (https://radicle.dev/2025/07/23/using-radicle-ci-for-development.html). Não medi |
| Nada exigiu servidor central no CI | medido (limitado) | Criar, clonar, patch, issue, delegados, backup e restauração funcionaram só com 3 a 6 nós em loopback sem DNS, sem bootstrap e sem explorador (`network: test`, `peers: static`). Isto **não** mede o comportamento na rede pública |

Não verificado: a rede pública (`iris`/`rosa`, descoberta, NAT, latência, volume), a interface web pública (`radicle.network`), `radicle.garden`, o broker de CI e qualquer comportamento com 10 ou mais nós.

## 12. Documentação, manutenção, licença e integrações

| Item | Classe | Fato / fonte |
|---|---|---|
| Licença | lido na doc | "MIT e Apache-2.0" (README do espelho: "distribuído sob os termos das duas licenças"); arquivos `LICENSE-MIT` ("Copyright (c) 2021 The Radicle Foundation") e `LICENSE-APACHE` na raiz do espelho. O tarball binário não inclui arquivo de licença (medido, seção 1) |
| Documentação | lido na doc | Há guias (início rápido, usuário, seed, protocolo) e FAQ em https://radicle.dev/guides/ e https://radicle.dev/faq; o guia do usuário e o de protocolo avisam sobre a vulnerabilidade de rede (seção 3). `rad <comando> --help` cobre todos os comandos (medido: `rad help` lista `auth, block, checkout, clean, clone, config, debug, follow, id, inbox, init, inspect, issue, ls, node, patch, path, publish, remote, seed, self, stats, sync, unblock, unfollow, unseed, watch`) |
| Manutenção | lido na doc + medido (API) | Seção 2 (cadência, commits, contribuidores, 2.0 em andamento) |
| Integrações | lido na doc / medido | `git` (remote helper `git-remote-rad`, medido); assinatura de commit com a chave Radicle (medido); API HTTP local (`radicle-httpd`, medido); CI por `cib` (lido); usar GitHub Actions em paralelo ao Radicle (blog de 2025-05-30, lido); Radicle Desktop (lido); empacotamento NixOS e repositório `apt` (lidos); migração: o FAQ diz que há ferramentas da comunidade em desenvolvimento para issues e PRs e não há espelhamento embutido (cron de `git pull` do GitHub e `git push rad`) |
| Ponto de contato com a equipe | lido na doc | `rad help` traz chat (Zulip) e e-mail `feedback@radicle.dev` (medido, R2 `[rad help]`) |

Não verificado: qualidade dos guias para quem nunca usou o Radicle (não fiz teste de usabilidade com pessoas), integração com tracker/CI externos além do que o blog descreve, e o estado das ferramentas de migração do GitHub.

---

## 13. Eventos durante a medição

- O primeiro commit da branch de medição (`246f2c6`) **não gerou run** em ~25 min (fila do Actions); um segundo commit (`591667c`) gerou o R1. Não mexi em configuração de CI.
- R1 foi bem-sucedido mas expôs lacunas do script: sem `rad sync --fetch` na carol antes de propor; endpoints do httpd errados (`/api/v1/projects`, o certo é `/api/v1/repos`); o passo "só com a chave" não esperava conexões e o `cd` seguinte falhava; a verificação da adulteração rodava no diretório errado. Corrigi e rodei de novo (R2); R3 foi uma 3ª rodada **só para diagnosticar** a recuperação só com a chave. Nenhuma rodada foi repetida por falha de download.
- O limite de requisições do GitHub estourou durante a leitura de tags (compartilhado entre ferramentas). Por isso as datas de 1.7.0 a 1.9.1 da seção 2 vêm de outras fontes.
- O rótulo "alice (removida)" no grupo do R2 `[alice (removida): sincroniza…]` é do meu script; no resultado a alice **não** foi removida.

## 14. Limites desta medição

- **Só loopback, 3 a 6 nós, 1 runner, 1 versão (1.10.3), 1 arquitetura (x86_64 musl).** Rede `network: "test"` e peers estáticos: **não** exercitei o bootstrap público (`iris`/`rosa`), NAT, latência, perda de pacotes, escala, repositórios grandes, concorrência pesada nem mais de 3 delegados.
- **Interface web e rede pública não são alcançáveis pelo CI**: tudo sobre `radicle.network`, `radicle.garden`, `app` ou seeds públicos é "lido na doc" ou "não verificado".
- **Repositórios privados não foram testados** (a doc os declara impróprios, seção 3).
- As chaves das medições são descartáveis e não foram impressas; a senha foi gerada no job e mascarada. Os e-mails dos commits são `@example.invalid`.
- Os tempos citados (≤ 1 s, ~9 s) são de um runner compartilhado, sem repetição estatística; cada fluxo rodou 1 vez por rodada (R2 e R3 repetiram as fases comuns; R1 também, com o script antigo).
- O mecanismo exato da rejeição do commit forjado e a causa da sessão antiga que bloqueia a reconexão do mesmo NID **não foram determinados** (seções 8 e 9).
- Dados do GitHub vêm do **espelho** (`radicle-dev/heartwood`), não do repositório original na rede Radicle. Os arquivos que li do espelho (README, `SECURITY.md`, `CONTRIBUTING.md`) são da branch padrão no dia da leitura, não fixados na tag; `CHANGELOG.md` e os testes de exemplo foram lidos na tag `7e1cb406`.
- Texto de documentação é o publicado no dia da leitura; o próprio FAQ tem partes datadas de abril de 2026.

## 15. Tabela: item do SPEC → resultado → como foi obtido

| Item do SPEC §7 (Etapa 1) | Resultado registrado | Como foi obtido |
|---|---|---|
| Criar e clonar um repositório | `rad init` e `rad clone` funcionaram em loopback; clone sem peers falha até `rad node connect` (seção 4) | medido, R2 e R3 |
| Abrir e revisar uma contribuição | patch por `git push rad HEAD:refs/patches`; revisão com rejeição, nova revisão e aceite; merge atualiza a ref canônica (seção 5) | medido, R2 e R3 |
| Gerenciar issues | abrir, comentar, atribuir, rotular, fechar; não delegado abre e não fecha issue de outro (seção 6) | medido, R2 e R3 |
| Configurar permissões e identidades | DID = chave Ed25519; delegados e limiar; com 2 delegados a remoção de um pelo outro não atingiu quórum no teste (seção 7) | medido, R1 a R3 |
| Verificar assinaturas e histórico | sigrefs por namespace; commit git assinado com a chave Radicle verifica; ref forjada em nó não chegou à réplica (mecanismo não determinado) (seção 8) | medido, R2 e R3; leitura de `--help` e da doc |
| Fazer backup e recuperar os dados | backup do `RAD_HOME` restaura NID e dados; só com a chave exige `rad node connect` neste teste; chave perdida = identidade nova (seção 9) | medido, R2 e R3 (diagnóstico); leitura da doc |
| Avaliar a experiência de quem contribui de fora | passos medidos para o contribuidor; leitura pelo `radicle-httpd`; navegador e rede pública não medidos (seção 10) | medido (parte local) + lido na doc + não verificado |
| Quais recursos dependem de servidor central | nenhum exigido em loopback; bootstrap `iris`/`rosa`, NAT e explorador dependem de infraestrutura do projeto segundo a doc (seção 11) | medido (limitado) + lido na doc |
| Documentação | guias e FAQ lidos; `--help` medido (seção 12) | lido na doc, medido |
| Manutenção | versões, commits e contribuidores com data de leitura (seção 2) | API do GitHub, changelog, posts |
| Licenciamento | MIT e Apache-2.0; tarball sem arquivo de licença (seções 1 e 12) | lido na doc; medido (tarball) |
| Integrações | `git`, assinatura SSH, `radicle-httpd`, CI broker, Desktop, GitHub Actions, Nix, apt (seção 12) | medido (3 primeiras) + lido na doc |
| Maturidade atual (versão, cadência, atividade) | 1.10.3 de 2026-09-07/08; 90 dias sem versão nova; 80 commits no espelho desde 2026-09-08 (seção 2) | API do GitHub, changelog, ponteiro `latest` |
| Estado de segurança declarado | rede sem criptografia nem autenticação em todas as versões lançadas até 2026-09-23; correção será uma versão maior incompatível (seção 3) | lido na doc |
