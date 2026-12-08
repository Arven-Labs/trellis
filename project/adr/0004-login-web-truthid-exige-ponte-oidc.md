# 0004: Integração com o forge e login web com TruthID via ponte OIDC

**Data:** 2026-12-08

## Contexto
O ADR 0003 fixou a v1 como site com identidade soberana (TruthID), compatível com Git. Faltava dizer se o trellis integra um forge ou o bifurca (a licença do Forgejo, GPL-3.0 desde a v9, contra o MIT do trellis) e como o login com TruthID chega ao forge.

O TruthID autentica por challenge-response e, pelo que li, não expõe OIDC: o `ROADMAP.md` do truthid (Sessão 199) o chama de "challenge-response, não OAuth2 padrão" e planeja uma strategy custom de OmniAuth; o `AUTH_FLOW.md` descreve o mesmo fluxo. Não li o `sdk/` nem o `integration/` do truthid. Gitea e Forgejo só entendem OIDC/OAuth2 para login externo. Os relatórios da Etapa 1 mediram o OIDC com um provedor de teste, não com o TruthID.

## Decisão
Decisões do dono, em 2026-12-08:
- **Integração, sem fork.** O forge roda sem modificação; o trellis liga por OIDC e API.
- **Login web com TruthID é requisito da v1**, e a v1 o entrega por uma **ponte OIDC** (serviço que fala OIDC com o forge e challenge-response com o TruthID).

## Alternativas descartadas
- Só autoria verificável dos commits por assinatura de chave: não entrega o login web. O Forgejo mostrou limites (`verified` não prova que o e-mail do autor é da conta; a assinatura SSH de usuário não foi verificada).
- Esperar o TruthID ganhar um provedor OIDC: nenhum item do PENDING dele indica isso, e criaria dependência de outro projeto.
- Fork do forge: descartado pelo dono.

## Consequências
- A ponte toca autenticação (AGENTS.md §4): exige confirmação do dono e o `security-auditor` antes de o PR sair de rascunho. Desenho e custo da ponte: não definidos (P-06).
- Com integração, a licença do Forgejo pesa pouco. Se o trellis for distribuído como produto, o limite entre integrar e obra derivada pede revisão jurídica; isto não é parecer.
- A escolha entre Gitea e Forgejo (P-01) não está fechada: depende de qual aceita melhor um provedor OIDC externo, o que não foi medido.
