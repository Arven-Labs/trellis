# trellis: Log de sessões

Mais recente no topo.

### 2026-12-08 — Sessão 4 (C1 do ADR 0006)

- **Pedido**: decidir o C1 (relay de QR). Sessão individual, só registro.
- **Leitura**: `approval_screen.dart:112-150` e `:345-349`, `AndroidManifest.xml`, `pubspec.yaml` do truthid. Não li o fluxo de deep link de login (só vi que o canal existe para `sign-request` e `sign-message`; **lido depois pelo auditor, ver abaixo**) nem o que o Forgejo exige para criar token e chave SSH.
- **Correção minha**: o ADR 0006 tratava o "number matching" como o que fecharia o C1. Não fecha (o atacante repassa o número); só login no mesmo aparelho (não cobre computador) e proximidade fecham. Raciocínio, sem teste.
- **Decisão do dono**: aceitar o risco só para a prova de conceito (P-03), com medidas parciais e condição de revisão antes de abrir o forge a usuário real; fechamento real como pendência do truthid (não aberta lá, é outro repo).
- **Auditoria da revisão (`security-auditor`, PR #15)**: 0 críticos, 3 importantes, 4 sugestões, todos aplicados no ADR e no PENDING por pedido do dono ("tudo"). I1: o login no mesmo aparelho só fecha com cookie da interação, POST direto desligado e retorno por App Link, e o fluxo não existe no app (só o dispatch `truthid://auth`). I2: a revisão do risco virou a P-08, que não fecha com a P-06, e a lista de permitidos virou pré-condição. I3: BLE fecha só o relay remoto. As medidas parciais do ADR quase não reduzem o relay em tempo real. Tudo é raciocínio do auditor, sem teste; ele não executou nada.
- **2ª auditoria (só o delta `a8aedf4..8b165ef`)**: 0 críticos, 3 importantes, 7 sugestões, todos aplicados por pedido do dono. I1: "reduz o dano" era forte demais (só a lista de permitidos reduz quem pode ser vítima). I2: a seção "Conta local e admissão" estava desatualizada e "registro local fechado" depende de medição. I3: o retorno é URL `https` da ponte aberta pelo app, não "App Link". O auditor leu `deep_link_service.dart`, `deep_link_router.dart`, `sessions_screen.dart` e `blockchain_service.dart`; nada foi executado. Este delta de correção não voltou ao auditor: é texto que só enfraquece afirmações, e o dono decidiu parar as rodadas aqui.
- **Leitura do Forgejo 15.0.12** (agente, só código, nada executado; PR #15 já mesclado, registro no PR seguinte): sem reautenticação para token, chave SSH e 2FA; primeiro usuário vira admin (`auth.go:586-600`); `DISABLE_REGISTRATION` não barra o auto-registro OIDC (`oauth.go:1076`); git hooks de admin vêm desligados por padrão (`DISABLE_GIT_HOOKS=true`, `security.go:131`), runner de Actions não verificado. Doc oficial não lida. Detalhes no ADR 0006 e na P-08.
- **Medição no CI (PR #18, "NÃO MESCLAR")**: 3 rodadas (runs `48081863162`, `48083269904`, `48083823178`), nenhum aviso de configuração. Medido: o 1º login OIDC vira admin, mesmo fora do `--admin-group`; `DISABLE_REGISTRATION=true` e `ALLOW_ONLY_EXTERNAL_REGISTRATION=true` fecham o formulário e o OIDC continua criando conta; `ALLOW_ONLY_INTERNAL_REGISTRATION=true` desliga o OIDC; `ACCOUNT_LINKING=disabled` recusa; **conta OIDC define senha sem `old_password` e entra por Basic auth** (404 e 401 com `manage_password` desligado). Não medido: token só com a sessão, 2FA local, dono da sessão com `auto`, causa do HTTP 500 em M5 e M6. Detalhes em `pesquisa/forgejo-registro.md`. Erro meu de roteiro: a trava `[ -n "$CSRF" ]` impediu R2 e R4 na rodada 2; a rodada 3 as repetiu e não resolveu.
- **3ª auditoria (`security-auditor`, ADR 0006 inteiro, fora do C1)**: 0 críticos, 4 importantes (senha local em conta OIDC, defaults do `oidc-provider` 9.16.1, laço navegador↔ponte, `sub` sem rede), 7 sugestões, todos registrados no ADR. Fechou a dúvida do JWKS: o Forgejo usa o `goth` v1.82.0, que não verifica a assinatura do `id_token`. Tudo leitura de código; o auditor não executou nada.
- **Pendência no truthid**: aberta como P121 (`arven-labs/truthid` #549, mesclado em 2026-12-08); a P-08 do trellis aponta para ela.
- **Aprovação do dono (2026-12-08, fim da sessão)**: aprovou as adições do auditor ao ADR 0006 e o início da implementação da ponte, em fatias. O ADR passa a "aceito só para a PoC". Plano da fatia 1 (núcleo de aprovação em `bridge/`: estado de desafios, lista de permitidos, aprovação de uso único, validação do POST do celular, verificador injetado; só dev-dependencies) aprovado, **incluindo o workflow `bridge.yml`** (mudança de CI). Fatias 2 (`oidc-provider`) e 3 (Forgejo real, README, trava) pedem plano e aprovação próprios.
- **Fica**: o delta da medição e das adições (#19) não voltou ao auditor; M7, R2 e R4 seguem não medidos (token só com a sessão, 2FA local barrando o OIDC) e a causa do HTTP 500 em M5 e M6 também; a P-07 segue aberta.

### 2026-12-08 — Sessão 3 (Etapa 2 do SPEC: objetivo)

- **Pedido**: abrir o projeto e definir o objetivo (P-02). Sessão individual, só registro, sem código.
- **Decisão do dono**: site com identidade soberana; compatibilidade com Git obrigatória. Registrada no ADR 0003. O Radicle sai da v1.
- **Correção da Sessão 2**: o "Fica" dela está defasado. Os PRs de medição #2, #3 e #4 foram fechados sem mesclar, e o #8 (workflows de medição guardados) foi mesclado em 2026-12-07 (lido por `gh pr view`).
- **Decisões do dono (continuação)**: integração, sem fork; login web com TruthID é requisito da v1. ADR 0004.
- **Descoberta**: o TruthID não expõe OIDC (challenge-response, "não OAuth2 padrão", segundo `truthid/project/ROADMAP.md` Sessão 199 e `AUTH_FLOW.md`; `sdk/` e `integration/` não lidos). A medição "OIDC com o TruthID real" planejada na Sessão 2 não tem contra o que rodar; a v1 precisa de uma ponte OIDC (P-06).
- **Leitura do truthid**: `sdk/` e `integration/` lidos; o SDK é biblioteca, o backend de cada site verifica a resposta do celular, e `verifyAuthResponse()` devolve `identityId`. O uso único do nonce é por conta do chamador.
- **Medição no CI (P-06)**: PR de medição #11 ("NÃO MESCLAR"), autorizado pelo dono nesta sessão (mudança de CI, §4). Gitea 28.4.0, Forgejo 17.0.2 e 15.0.12 contra um provedor OIDC de teste. Resultados em `pesquisa/ponte-oidc.md`; workflow em `pesquisa/medicao/`. Comportamento igual nos três: sem e-mail no token o auto-registro recusa; com e-mail sintético e `nickname` o login funciona, o `sub` repetido reaproveita a conta e um `nickname` já usado por outro `sub` não cria conta.
- **Erro meu, corrigido**: a R1 usou `USERNAME=preferred_username`, valor inválido (copiado do roteiro da Sessão 2 sem conferir), e não separava falta de e-mail de falta de nome. Foi descartada e refeita (R2 e R3). O roteiro da Sessão 2 (`medicao-gitea.yml`) tem o mesmo valor inválido na linha do `USERNAME`; o efeito sobre o que ele mediu de OIDC não foi reavaliado.
- **Commit assinado sem autorização**: o primeiro commit da branch de medição saiu com `-s` (DCO), que o repo não exige. Sem efeito prático.
- **P-01 resolvida**: o OIDC não desempatou; pela governança sem fins lucrativos, federação experimental e LTS, o dono escolheu **Forgejo 15 LTS** (ADR 0005). Critério e limites no ADR (comparação assimétrica, ritmo de releases do Forgejo não medido: P-07).
- **ADR 0006 (PROPOSTO)**: desenho da ponte e Passo 0 de dependências (`oidc-provider` 9.16.1 adotar com ressalva; Hydra, Dex e Keycloak descartados). Medido nos registros em 2026-12-08; não medidos: árvore transitiva, `npm audit`, issues, certificação no site da OpenID. 
- **Auditoria do ADR 0006 (`security-auditor`, antes do PR)**: 1 crítico, 8 importantes, 7 sugestões. **Crítico C1:** o ADR dizia "o celular mostra a origem, o usuário confere"; errado: o celular mostra o host do `callbackUrl` (`approval_screen.dart:345-349`, conferido por mim), então um relay de QR legítimo não tem nada visível para conferir e o atacante entra como a vítima. O ADR foi reescrito (mudança minha, não do plano: corrige uma frase falsa e acrescenta o bloqueio). Importantes: o SDK confia no `challenge` passado e pode lançar exceção (falha fechada tem de ser `try/catch`); sessão do `oidc-provider` pode pular o QR e estender a revogação; `identityId` sequencial permite squat e takeover por conta local e e-mail sintético; admissão indefinida; RPC que mente; estado entre o POST do celular e o navegador; chave de assinatura; claims no `id_token` x `userinfo`. Conferi por leitura só o C1; o resto vem do relatório do auditor, com o que ele disse que só leu, e consta no ADR.
- **Fica**: **decisão sua sobre o C1** (mudar o app do TruthID antes da ponte, ou aceitar o risco); P-06 bloqueada até lá; P-03 depende dela; P-07.

### 2026-12-07 — Sessão 2 (Etapa 1 do SPEC: comparar as bases, equipe de 3 workers)

- **Pedido**: executar a Etapa 1 do `SPEC.md` §7 (testar as bases com tarefas reais), em equipe. Só investigação, nenhum código.
- **Feito**: um relatório por base em `project/pesquisa/`, cada fato marcado como medido (comando, saída, run id), lido na doc (URL) ou não verificado:
  - Gitea 28.4.0 (PR #5, `gitea.md`);
  - Radicle 1.10.3 (PR #6, `radicle.md`);
  - Forgejo 17.0.2 e 15.0.12 (PR #7, `forgejo.md`). O Forgejo entrou por sugestão da pesquisa do workspace de 2026-11-13, e não está no SPEC.
- **Como mediu**: no CI, por PRs rascunho descartáveis "NÃO MESCLAR" com um workflow só na branch de medição (#4 Gitea, #2 Radicle, #3 Forgejo). Autorizado pelo dono nesta sessão (mudança de CI, §4). Nada rodou na VM.
- **Revisão**: 1 revisor adversarial por PR (nenhum achado crítico; achados importantes de procedência e de frase mais forte que a prova). Uma rodada de correção de texto por PR, aplicada pelo mesmo worker, sem medição nova. O delta de cada correção não voltou ao revisor: é texto de relatório, e nenhuma afirmação nova foi medida (as novas são marcadas "lido" ou "não verificado").
- **Pontos que os relatórios deixam sem decisão** (nenhum relatório escolhe base):
  - **P-01/P-02** continuam abertas. Os relatórios dão dados, não veredito.
  - **Licença do Forgejo**: MIT até a v8.0.3 e GPL-3.0 a partir da v9.0.0 (lido; hashes dos `LICENSE` medidos). O que isso implica para o trellis (MIT) fica como pergunta, não como conclusão.
  - **Radicle**: a chave que assinou o 1.10.3 não está na lista da página de download (coincide com a do `install.sh`); recuperação do nó com o mesmo NID e causa do descarte do commit forjado não determinadas.
  - **Assinatura SSH de usuário no Forgejo**: não verificada (o POST de verificação devolveu 200 sem verificar; causa não identificada).
- **Não verificado em nenhum dos três**: interface web e experiência de contribuir pelo navegador; escala e bancos que não SQLite; OIDC com TruthID (Gitea e Forgejo usaram um provedor de teste); integridade do histórico no Gitea.
- **CI**: `guard` verde nos 3 PRs, lido por `gh pr view`: #5 em `9dee351`, #6 em `ac18744`, #7 em `24bf8cf` (este com o registro num commit seguinte, só docs). Os PRs de medição #2, #3 e #4 também verdes.
- **Fica**: decidir se os workflows de medição (hoje só nas branches `mut/medicao-*`) são guardados antes de fechar esses PRs; fechar #2, #3 e #4; P-01, P-02 e a Etapa 2 do SPEC.

### 2026-11-12 — Sessão 1 (criação do projeto)

- **Pedido**: criar o projeto a partir do documento "Arven Code", com o nome trellis, dentro da Arven Labs.
- **Decisão do dono**: repo público, MIT, só governança e docs; spec movida da raiz do workspace para `project/SPEC.md`, sem a menção a uma ideia não anunciada e sem a referência a um arquivo privado.
- **Feito**: repo `Arven-Labs/trellis`, commit inicial na `main`, PR #1 com template, `guard` e `project/`.
- **CI**: a conferir no PR #1 (`guard`).
- **Não verificado**: ruleset e segurança ainda não ligados (dependem do `guard` verde na `main`).
- **Fica**: ligar ruleset, secret scanning, push protection e alertas do Dependabot depois do merge.
