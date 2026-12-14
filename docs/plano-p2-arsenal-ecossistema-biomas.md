# Plano P2 — Arsenal Completo, Ecossistema Vivo e Novos Biomas

**Projeto:** Side Extraction  
**Prioridade:** P2 (Médio Prazo — expansão de conteúdo e rejogabilidade após P0 e P1)  
**Pré-requisito:** P0 e P1 validados em playtest  
**Fontes da verdade:** `./docs/old/brainstorm_finalizado_side_extraction.md` (§1, §3, §4), `./docs/gdd-preliminar.md` (§4.3, §6)

---

## 1. Objetivo do P2

Multiplicar a variedade tática, a progressão de equipamento e a rejogabilidade das raids por meio de 3 grandes expansões:
1. **Arsenal Completo, 5º Slot de Mod (`stock`), Tiers de Equipamento e Durabilidade/Reparo.**
2. **Ecossistema Vivo de IA (Looting Autônomo + Novos Arquétipos + Mutantes/Chefes).**
3. **Novos Biomas Subterrâneos** com hazards ambientais únicos e progressão de desbloqueio.

---

## 2. Divisão Clara de Responsabilidades

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| Tabelas de armas/mods/tiers, durabilidade/reparo, IA de looting e novos comportamentos/chefes, gerador procedural multi-bioma, hazards novos e UI de seleção de setor | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**` |
| Sprites HD 3× das novas classes de armas, mods de coronha, equipamentos de tiers superiores, novas facções/mutantes/chefes e tilesets/props de cada novo bioma | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Responsabilidades do OpenCode (Código, Sistemas, UI e Testes)

### WP2.1 — Arsenal Completo + 5º Slot (`stock`) + Tiers de Equipamento + Durabilidade
* **Origem:** Brainstorm §1 e §4; GDD §4.3.
* **Novas classes de armas (`./src/shared/weapons.ts`, `./src/shared/items.ts`):**
  * **Carabina Semiautomática** (`weapon_carbine`, ex. calibre `5.56` ou `9mm+P` — alta precisão a média distância).
  * **Rifle de Assalto** (`weapon_rifle` — automático versátil, alto recuo sem mods).
  * **Rifle Sniper** (`weapon_sniper` — altíssimo dano/penetração, cadência lenta, recuo forte).
  * **Arma Pesada / Lança-Granadas** (`weapon_grenade_launcher` — alto peso, munição rara, destrói barricadas/grupos).
  * **Carga de Demolição (`item_breach_charge`):** explosivo plantável em paredes frágeis ou portas reforçadas com detonação temporizada.
* **5º Slot de Mod — Coronha (`stock`):**
  * Expandir `EquipSlot` para incluir `'stock'` (ex.: `mod_stock_light` reduz peso/tempo de mira; `mod_stock_heavy` reduz drasticamente o recuo) com acoplamento via socket `stock` no `WeaponMount`.
* **Tiers de Equipamento e Novos Slots:**
  * Tiers de **Armadura** (Leve 20%, Tática 35%, Pesada 50% com penalidade de peso), **Cintos** (3, 4 e 5 slots 1×1) e **Mochilas** (6×5, 8×6, 10×7).
  * Slot opcional de **Capacete / Máscara** (proteção contra dano crítico / resistência a gás em biomas avançados).
* **Durabilidade e Reparo:**
  * Adicionar `durability` / `maxDurability` em armas e armaduras; desgaste por disparo/dano recebido.
  * Ação de **Reparo** no Abrigo (gastando `CR` ou `Sucata`).

### WP2.2 — Ecossistema Vivo de IA + Novos Arquétipos e Chefes
* **Origem:** Brainstorm §4; GDD §6.
* **Looting Autônomo de Inimigos:**
  * Facções humanas (`Scavengers` e `Corporativos`) passam a investigar caixas próximas e **saquear corpos de inimigos abatidos** (trocando por armas melhores ou carregando itens que caem como loot extra quando o jogador os embosca).
* **Novos Arquétipos de Inimigos:**
  * **Pesado / Juggernaut Corporativo:** lento, alta armadura, escudo/rifle pesado, protege áreas de cofre.
  * **Pesquisador / Técnico:** comportamento evasivo, carrega cartões-chave e eletrônicos de alto valor.
  * **Criaturas Mutantes (Corpo-a-Corpo / Emboscada):** rápidas no escuro, ignoram lanterna ou reagem agressivamente à luz, escalam/saltam obstáculos.
  * **Anomalias Ambientais:** zonas instáveis (pulso elétrico ou térmico periódico) que exigem leitura visual e timing.
  * **Chefe de Setor (Boss):** 1 encontro opcional de altíssimo risco/recompensa em sala especial com loot exclusivo/raro.

### WP2.3 — Novos Biomas e Seleção de Setor
* **Origem:** Brainstorm §3; GDD §6.
* **Arquitetura Multi-Bioma (`./src/shared/procgen/`):**
  * Parametrizar `sectorBuilder.ts` e `roomTemplates.ts` por `BiomeId`:
    1. `industrial` (já existente — Complexo Industrial / Caldeiras).
    2. `mall` (**Shopping Soterrado** — salões amplos com vários andares de mezaninos/escadas rolantes quebradas, foco em combate aberto e visibilidade).
    3. `metro` (**Metrô / Túneis Alagados** — corredores longos, vagões como cobertura, **água eletrificada** como hazard reativo).
    4. `labs` (**Laboratórios de Contenção** — portas eletrônicas múltiplas, **vazamentos de gás tóxico**, mutantes e loot high-tech de maior valor).
  * **Seleção no Abrigo:** Tela/seletor de destino antes de clicar em `ENTRAR NA INCURSÃO`, mostrando nível de perigo, hazards presentes, loot predominante e condição de desbloqueio (ex.: extrair X vezes ou pagar acesso/cartão).

---

## 4. Responsabilidades do Antigravity (Arte, Technical Art e Catálogo)

> Cada sub-lote abaixo deve ser planejado e aprovado individualmente antes da geração (`./GEMINI.md` §5.2).

### Arte P2.1 — Novas Armas, Coronhas e Tiers de Equipamento (HD 3×)
* Sprites laterais ortográficos + sockets (`muzzle`, `optic`, `underbarrel`, `magazine`, `stock`) para: Carabina, Rifle de Assalto, Sniper, Lança-Granadas e Carga de Demolição.
* Sprites de mods de coronha (`mod_stock_light`, `mod_stock_heavy`) e ícones HD 3× dos novos calibres, armaduras, capacetes, cintos e mochilas de tiers superiores.
* Variantes de retrato do operador no inventário caso o equipamento mude drasticamente (ex.: armadura pesada / máscara de gás).

### Arte P2.2 — Novos Inimigos, Mutantes e Chefes (HD 3×, Rig Chibi 1.6H)
* Conjuntos modulares 4 peças (ou sprites dedicados para criaturas) para:
  * Corporativo Pesado (Juggernaut),
  * Pesquisador (traje hazmat desbotado),
  * 2 arquétipos de Mutantes subterrâneos (silhueta imediatamente distinta de humanos no cone da lanterna),
  * 1 Chefe de Setor (escala maior ~2.0H–2.2H com emissivos vermelhos marcantes).

### Arte P2.3 — Tilesets, Props e Parallax dos Novos Biomas (HD 3×)
* **Shopping Soterrado:** tiles de piso cerâmico rachado, vigas/vitrine quebrada, manequins/quiosques, placas neon apagadas/piscando.
* **Metrô Alagado:** tiles de azulejo de estação, trilhos, carcaça de vagão, poças d'água com arcos elétricos.
* **Laboratórios de Contenção:** painéis brancos/cinza encardidos, cápsulas de vidro quebradas, terminais ciano, nuvens de gás esverdeado.
* Registrar todos os novos `tile_*`, `prop_*`, `bg_*` em `./public/assets/asset_catalog.json` preservando o contrato de dimensões e `pixelDensity: 3`.

---

## 5. Critérios de Aceite do P2

* [ ] Todas as 7 classes de armas planejadas + 5 slots de mod + durabilidade/reparo funcionando com balanceamento testado em Vitest.
* [ ] Facções saqueiam corpos/containers dinamicamente; pelo menos 1 mutante, 1 elite/pesado e 1 chefe de setor jogáveis.
* [ ] Jogador escolhe entre pelo menos 2 novos biomas além do Industrial, cada um com hazard ambiental distinto (água eletrificada, gás tóxico) e identidade visual própria.
* [ ] Todos os assets novos integrados exclusivamente via `asset_catalog.json`, com fallback funcional durante o desenvolvimento paralelo.
