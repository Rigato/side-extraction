# Plano P1 — Tensão no Escuro e Identidade de *Extraction Shooter*

**Projeto:** Side Extraction  
**Prioridade:** P1 (Alto Impacto — executar após concluir P0)  
**Pré-requisito:** P0 concluído (Áudio, Economia/Comerciante, Ambiente Inflamável e Correções de Inventário/Grapple estáveis)  
**Fontes da verdade:** `./docs/old/brainstorm_finalizado_side_extraction.md` (§1, §3, §4), `./docs/gdd-preliminar.md` (§3, §4)

---

## 1. Objetivo do P1

Elevar o jogo de um protótipo funcional para um **extraction shooter genuinamente tenso e memorável**, trazendo os 4 pilares do brainstorm original que criam dilemas constantes de risco vs. recompensa durante a raid:
1. **Extração sob Pressão** (estilo *Helldivers 2*).
2. **Escalada de Perigo pelo Relógio da Raid** (estilo *Don't Starve* / *Quasimorph*).
3. **Crafting Básico & Desmontagem em Campo**.
4. **Pet / Drone como Container Seguro (*Safe Container*)**.

---

## 2. Divisão Clara de Responsabilidades

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| Mecânicas de ondas/sirene de extração, fases do relógio, crafting/desmontagem, entidade/slots do Pet, persistência e UI | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**` |
| Sprites HD 3× do Pet/Drone (Chibi 1.6H), sinalizador/sirene de extração ativa, ícone de Safe Container, peças/materiais de crafting e catálogo | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Responsabilidades do OpenCode (Código, Sistemas, UI e Testes)

### WP1.1 — Extração sob Pressão (Estilo *Helldivers 2*)
* **Origem:** Brainstorm §3.
* **Problema atual:** Hoje extrair exige apenas esperar 3 segundos em um ponto passivo em `./src/game/systems/ExtractionSystem.ts`.
* **Implementação:**
  * Diferenciar **Extração Silenciosa/Padrão** (se mantida como opção mais distante/rara ou com requisito, ex.: cartão/energia) vs. **Extração de Sinalizador / Alarme (padrão de alto risco)**.
  * Ao ativar o terminal de extração:
    * Dispara **contagem regressiva de extração** (ex.: `15`–`20 s`) com sirene sonora (`AudioSystem`) e pulso luminoso ciano/âmbar visível no `LightingSystem`.
    * Emite um evento de ruído de grande alcance que alerta inimigos próximos e faz **spawn de 1 a 2 ondas leves de reforço** vindas das salas conectadas.
    * O jogador precisa **defender a zona** (não precisa ficar imóvel num pixel; pode lutar dentro do raio da sala/plataforma) até o elevador/cápsula liberar, entrando na zona final para extrair.
  * **HUD:** Banner/contador tático de extração ativa com progresso e aviso de patrulha hostil se aproximando.

### WP1.2 — Escalada de Perigo pelo Relógio da Raid (*Don't Starve* / *Quasimorph*)
* **Origem:** Brainstorm §4.
* **Problema atual:** `./src/game/systems/RaidClockSystem.ts` apenas conta até `00:00` e encerra/mata o jogador.
* **Implementação:**
  * Dividir o relógio da raid em **3 faixas de alerta** (ex.: `Fase 1 — Estável` > 50% do tempo; `Fase 2 — Alerta de Setor` 50%–20%; `Fase 3 — Colapso / Crítico` < 20%):
    * **Fase 2:** Iluminação fluorescente do complexo sofre falhas intermitentes mais intensas (flicker ampliado no `LightingSystem`), inimigos ficam mais alertas (raio de detecção ligeiramente maior) e surgem patrulhas errantes extras.
    * **Fase 3:** Luzes de teto entram em modo de emergência (redução de luz ambiente + piscadas vermelhas/âmbar), sirene distante periódica, inimigos mais agressivos pressionando o jogador para extrair imediatamente.
  * Expor `dangerPhase: 1 | 2 | 3` no estado da raid (`src/shared/state.ts`) para HUD, `LightingSystem` e `AudioSystem` reagirem sem acoplamento.

### WP1.3 — Crafting Básico no Abrigo e Desmontagem em Campo
* **Origem:** Brainstorm §1 e §4.
* **Implementação:**
  * **Desmontagem em campo (In-Raid):** No painel de detalhes de itens na Mochila, adicionar ação `DESMONTAR` (com confirmação de 2 cliques ou barra breve de 1,5 s) para armas, mods ou equipamentos excedentes, convertendo-os em `loot_scrap` / `loot_electronics` mais leves e compactos.
  * **Tabela de receitas (`./src/shared/crafting.ts`):**
    * Munição `9mm` / `12g` (a partir de `Sucata`).
    * `Granada` (a partir de `Sucata` + `Eletrônicos`).
    * `Medkit` (a partir de `Suprimentos médicos` + `Sucata`).
    * Mods táticos básicos (a partir de `Sucata` + `Eletrônicos`).
  * **UI no Abrigo:** Nova aba `BANCADA` no `BaseOverlay` listando receitas, ingredientes disponíveis (lendo Stash + Mochila), botão `FABRICAR` via `cmd:craftItem` validado no backend (`InventorySystem`).

### WP1.4 — Pet / Drone como Container Seguro (*Safe Container*)
* **Origem:** Brainstorm §1 e §4; GDD §3.
* **Implementação:**
  * **Dados & Save (`./src/shared/items.ts`, `./src/shared/persistence.ts`):**
    * Nova grade persistente **`safeGrid`** (inicialmente **`2×1`** ou **`2×2`** — começar com **`2×1`** para manter a tensão alta sem anular o risco de morte).
    * Restrição balanceada: proibir armas grandes ou itens maiores que a grade; ideal para guardar `item_keycard`, `Eletrônicos`, `Medkit` ou `Munição` valiosa.
    * **Regra na morte:** Ao morrer na raid, o conteúdo de `safeGrid` **NÃO é perdido** e retorna ao Abrigo intacto junto com o equipamento vestido.
  * **Presença no mundo (`./src/game/entities/PetFollower.ts`):**
    * Pequeno drone/autômato industrial ou pet tático flutuante/terrestre que segue o jogador com suavização, sem collider físico bloqueante e invulnerável no v1 (foco na leitura visual e charme Chibi Noir).
    * Usar fallback geométrico proporcional até os sprites do Antigravity entrarem no catálogo.
  * **UI:** Mini-grade `COFRE PET (SEGURO)` no `InventoryOverlay` e no `BaseOverlay`, com borda ciano distinta e badge `PROTEGIDO NA MORTE`.

---

## 4. Responsabilidades do Antigravity (Arte, Technical Art e Catálogo)

> Sempre apresentar o plano do lote para aprovação antes de gerar novas imagens (`./GEMINI.md` §5.2).

### Arte P1.1 — Pet / Drone Tático Industrial (HD 3×)
* Criar sprite Chibi Noir do companheiro (ex.: **Mini-Drone Carga "Mula-01"** ou **Autômato Cão Industrial** — a definir com o usuário antes da geração):
  * `pet_drone_idle` / `pet_drone_move` (com LED emissivo ciano indicando estado seguro, seguindo o padrão de silhueta limpa Chibi 1.6H e sem sombra no chão).
  * Ícone de UI `icon_pet_safe` (HD 3×) para o cabeçalho do container seguro.

### Arte P1.2 — Terminal / Sinalizador de Extração sob Pressão (HD 3×)
* Variante ativa do beacon/terminal de extração (`prop_extraction_terminal_idle`, `prop_extraction_terminal_active`) com giroflex/luz de alerta ciano-âmbar para diferenciar visualmente antes e durante a contagem regressiva.

### Arte P1.3 — Materiais de Crafting & Ícones de Bancada (HD 3×)
* Caso sejam introduzidos novos materiais (ex.: `Polímero`, `Pólvora`, `Circuito`), gerar os ícones de inventário HD 3× no mesmo padrão dos 11 ícones existentes (`./scripts/assets/process_ui_icons.py`) e registrar no `asset_catalog.json`.

---

## 5. Critérios de Aceite do P1

* [ ] Ativar extração dispara contagem regressiva, feedback audiovisual de alarme e atrai reforços hostis reais; extrair após sobreviver preserva todo o loot.
* [ ] Relógio da raid altera claramente atmosfera, iluminação e agressividade conforme entra nas fases 2 e 3.
* [ ] É possível desmontar itens em raid por sucata e fabricar suprimentos na Bancada do Abrigo consumindo recursos corretamente.
* [ ] Itens guardados na grade do Pet sobrevivem à morte na raid e persistem entre sessões no `localStorage`, com o companheiro acompanhando o operador visualmente no mapa.
* [ ] Suite Vitest + `typecheck` + `build` 100% verdes.
