# Plano de Lote de Assets v3 — Antigravity (Reintegração Visual do Rig)

> **Status:** documento oficial (2026-12-10), aprovado pelo usuário via orquestrador. **Substitui o v2 na sequência de trabalho** (v2 mantido como histórico; suas regras de aceitação §0 continuam valendo integralmente).
> **Gatilho deste documento:** o dono reprovou a montagem do personagem ("cabeça e mochila completamente desconectadas") e tinha razão. Quórum técnico de **3 modelos de visão independentes** (Kimi K3.1-Pro, GPT-6 Luna, Gemini 4 Argon — todos sem conhecer as análises anteriores) confirmou por 3/3: **"peças flutuantes"**. Leitura anterior que dizia "montado" respondia à pergunta errada ("existe contato?" — existe, uma ponta) em vez de "**quão larga é a conexão?**". A régua nova: conexão larga + olho do dono.

---

## 0) Estado atual (o que já foi resolvido e o que falta)

| Junta | Estado | Evidência |
|---|---|---|
| **Mochila** | ✅ **RESOLVIDA por catálogo** (OpenCode, 2026-12-10): socket `back` deslocado `18.5 → 5.5` (+13 px de sobreposição oculta atrás do tronco) | Gemini: vão de 27–35 px (4×) → **0 px em toda a extensão das costas**; ~45–65% do saco espiando com contato contínuo; alça convergindo no ombro. Suíte 1129/1129 verde. |
| **Cabeça** | ❌ **PENDENTE — exige regeneração da arte** | Contato de **6–7 px** sob capacete de **26 px** (17–25% da largura); cunha afunilando 9→6 px em y=21..25; recortes escuros em V sob a nuca e sob a máscara. Nenhuma correção de catálogo resolve sem quebrar os 80 px do GDD. |
| **Quadril/coxas** | ⚠️ **MENOR, mas confirmado 3/3** | Estreitamento central ~25 px na base do tronco com recortes escuros laterais — coxas "destacadas da cintura" (Gemini; GPT-6 idem). |
| Arma sobre o capacete | ⚠️ cosmético | Cano cruza a cabeça em certas poses — avaliar na reintegração. |

## 1) ETAPA 1 — Reintegração estrutural do rig (PRIORIDADE MÁXIMA; faça antes de qualquer produção nova)

### 1.1 — `head.png`: regenerar com pescoço/trapézio real (26×26 de referência, tolerância GDD)
**Problema medido (base para a spec):** gola em cunha que afunila de 9 px para 6 px na base (y=21..25) e encosta numa gola de tronco de 7 px — contato efetivo de 6–7 px sob um capacete de 26 px, com duas cunhas de fundo escuro (V) sob a nuca e sob a máscara/respirador.
**Requisitos da arte nova (GDD §5 flexibilizado em 2026-12-10 — leia antes):**
1. **Largura de conexão ≥ 60% da largura do capacete** (≥16 px na região de contato): a base da peça deve ter pescoço + trapézio ocupando a extensão, não uma ponta.
2. **Sobreposição desenhada e agora LIBERADA pela tolerância:** o pescoço mergulha **4–8 px PARA DENTRO** da gola do colete (oculto atrás do tronco, que renderiza na frente — mesma técnica da mochila resolvida). SEM recortes em V de fundo visível. A cúpula do capacete **não precisa encolher** para compensar: altura montada 74–84 px é aceitável (referência 80); pernas/quadril/pés continuam intocados (pés em y=0 é fixo).
3. **Quadro:** mantenha 26×26 se couber; se o pescoço pedir, quadros até 26×30 são aceitáveis (catalog `width/height` + âncoras medidas no PNG final, atualizadas NO MESMO COMMIT — regra 7 do v2).
4. Estilo: mesma âncora SMG; capacete/máscara mantendo identidade ("Noir Industrial", paleta 70/25/5).

### 1.2 — `torso.png`: quadril que sobrepõe as coxas (30×28)
Base do tronco com **cintura/quadril preenchido** sobrepondo o topo das coxas (as pernas de trás renderizam ATRÁS do tronco — a sobreposição é oculta; a da frente fica sob o tronco até a linha do quadril). Eliminar os recortes escuros laterais na junção (estava ~25 px de estreitamento central com notches). Manter `hip` socket medido no PNG final.

### 1.3 — Rigs das facções (Lote 2): aplicar o MESMO padrão
As cabeças/torsos de `char_scavenger_*` e `char_corporate_*` foram gerados no estilo antigo e **herdam o problema do pescoço**. Antes de qualquer consumo em gameplay: regerar cabeças (e torsos se precisarem) com a spec 1.1/1.2 e medir âncoras. (O lote 2 está validado mecanicamente 48/48 — dims, alpha, Lab 48 LOADED/0 FAILED — e visível no Lab; a reintegração é o que falta para ele valer em cena.)

### 1.4 — Verificação da arma sobre a cabeça
Avaliar as poses: se o cano cruzando o capacete persistir em repouso/mira neutra, tratar como ajuste de pose/mount (orquestrador/OpenCode investiga — não é arte).

## 2) ETAPA 2 — Produção nova: PAUSADA até a aprovação da Etapa 1

**Não gerar novos assets até:** (a) a reintegração do rig base (1.1/1.2) aprovada pelo dono (olho a 4× + quórum de modelos medindo largura de conexão), (b) os rigs de facção reintegrados (1.3). Depois disso, a produção retoma por famílias (o lote 2 está entregue; a próxima frente de geração será definida junto com as waves OpenCode de consumo — inimigos em cena, mods, props, efeitos, ícones — para arte e código caminharem juntos).

## 3) A régua de aceitação v3 (vale para TUDO de rig daqui em diante)

1. **Pergunta certa:** "quão larga é a conexão e quanto da base fica sobre o vazio?" — nunca "existe contato?".
2. **Largura de conexão ≥60% da peça** nas juntas críticas (pescoço, contato de mochila), ou sobreposição oculta comprovada.
3. **Silhueta contínua:** montado a 4× no Lab, o corpo lê como UM contorno — sem cunhas de fundo escuro em juntas.
4. **Quórum técnico:** medidas por visão (gemini-4-argon como referência de precisão; kimi/gpt-6 como contracheque).
5. **Aceitação final: o olho do dono** no Lab a 4×. Modelo nenhum aprova sozinho; o dono nenhum modelo derrota.
6. Pipeline e regras do v2 §0 (dims, alpha, âncoras medidas, folhas em escala relativa, validação por asset) seguem valendo.
