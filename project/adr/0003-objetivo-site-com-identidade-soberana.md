# 0003: Objetivo da v1: site com identidade soberana, compatível com Git

**Data:** 2026-12-08

## Contexto
A Etapa 2 do `SPEC.md` pede definir o objetivo antes de escolher a arquitetura (P-02). A Etapa 1 deixou relatórios medidos de Gitea, Radicle e Forgejo em `project/pesquisa/`, sem veredito.

## Decisão
Decisão do dono, em 2026-12-08:
- A prioridade da v1 é um **site acessível pelo navegador**, com experiência familiar e identidade mais soberana (TruthID).
- A v1 **precisa ser compatível** com os fluxos existentes de Git e as ferramentas populares.
- O **Radicle não é a base da v1**. Fica como horizonte, não descartado para sempre.

## Alternativas descartadas
- Rede P2P como prioridade: o fluxo é próprio, não é Git comum, e a interface web e a contribuição pelo navegador ficam mais distantes do objetivo.
- Compatibilidade Git "desejável": descartada pelo dono, porque a adoção depende dela.

## Consequências
- A P-01 se reduz a **Gitea ou Forgejo**. Faltam a licença do Forgejo (GPL-3.0 desde a v9.0.0, contra o MIT do trellis) e a medição do OIDC com o TruthID real, que nenhum relatório fez.
- O diferencial a validar na Etapa 3 tende a identidade (TruthID) e autoria verificável sobre o forge, não um forge novo.
- Esta decisão não escolhe base nem diz se o trellis é integração ou fork.
