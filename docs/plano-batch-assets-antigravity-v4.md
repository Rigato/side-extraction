# Plano de Lote de Assets v4 — Antigravity (Produção Generosa)

> **Status:** documento oficial de produção (2026-12-10), aprovado pelo usuário via orquestrador. Sucessor do v3 (reintegração do rig — mantido como histórico; a régua de aceitação v3 §3 continua valendo INTEGRALMENTE).
> **Âncora de estilo:** a cabeça nova do operador (26×28, pescoço largo) + `weapon_smg` — anexar como referência em todos os prompts.
> **Princípio da versão:** arte e código caminham juntos — cada família abaixo tem uma **wave OpenCode de consumo** correspondente; gerar na ordem das famílias faz cada lote aparecer no jogo logo após integração. Nada de chave sem consumidor pendente por muito tempo.

## 0) Regras que seguem valendo
Pipeline e aceitação do v2 §0 + régua do v3 §3 (largura de conexão ≥60% nas juntas críticas, silhueta contínua a 4×, âncoras medidas no PNG final, quórum de visão medindo, **aceitação final pelo olho do dono**). Folhas brutas em escala relativa correta. Recolors por script = cota zero.

---

## 1) Famílias do lote (ordem sugerida = impacto × integração)

### F1 — Identidade das facções em cena (fecha o visual dos inimigos; wave OpenCode: Enemy.ts consumir catálogo)
| Item | Spec | Nota |
|---|---|---|
| `char_scavenger_backpack_scrap` | 20×24, mesmas âncoras da mochila do operator (back em sobreposição) | Mochila de sucata: remendos, tampas, ferro |
| `char_corporate_backpack_radio` | 20×24 idem | Mochila-rádio com antena EMISSIVA vermelha |
| `char_operator_head_b` (opcional) | 26×28, âncoras iguais à head v3 | Capacete pesado alternativo (variação de loadout futuro) |
| Acessórios de facção (2-3) | 10–20 px, pivots na base | Ombreira de sucata / braçadeira corporate |

### F2 — Mundo mais vivo (enriquece o setor; wave OpenCode: procgen colocando props + iluminação pegando light_fixture)
| Item | Spec | Nota |
|---|---|---|
| `prop_cables` | 48×24, pivot teto | Cabeamento pendurado |
| `prop_sign_industrial` | 24×16 | Placa de setor (pode ter EMISSIVO âmbar fraco) |
| `prop_rubble` | 48×24, pivot base | Entulho/concreto quebrado |
| `prop_terminal` | 36×40, pivot base | Terminal morto (tela rachada) |
| `prop_locker` | 48×64, pivot base | Armário industrial (par de portas) |
| `prop_valve` | 16×24, pivot base | Válvula de cano (variação da tubulação) |
| `prop_barricade_fragile` | 48×48, pivot base | **Barricada frágil** — rachaduras âmbar marcadas (GDD §4.4 "marcadas"); substitui o marcador desenhado por código |
| `prop_vault_door` | 48×96, pivot base | **Porta do cofre** com moldura âmbar e leitor de keycard |
| `prop_keycard_reader` | 12×16, pivot base | Leitor junto à porta (luz vermelha/ciano) |

### F3 — Loot visível no chão (recompensa legível; wave OpenCode: LootPickup/Container render por catálogo)
| Item | Spec |
|---|---|
| `loot_scrap_pile` | 24×16, pivot base |
| `loot_ammo_box_9mm` | 20×14, pivot base |
| `loot_ammo_box_12g` | 20×14, pivot base |
| `loot_medkit_world` | 16×14, pivot base (cruz âmbar emissiva) |
| `loot_grenade_box` | 20×14, pivot base |
| `loot_keycard_world` | 14×10, pivot base (cartão ciano emissivo) |

### F4 — Efeitos e acabamento (juice; wave OpenCode: wiring dos FX)
| Item | Spec | Nota |
|---|---|---|
| `fx_muzzle_flash` | 16×12 | Substitui o flash desenhado por código |
| `fx_dust_puff` | 24×16 | Poeira ao cair da plataforma (`S`) e ao pousar |
| `fx_explosion_1/2/3` | 48×48, 3 frames | Sequência da explosão (âmbar emissivo) |
| `fx_grapple_hook` | 10×10, pivot ponta | Ponta do gancho (substitui desenho por código) |
| `fx_smoke` | 24×32 | Coluna de fumaça constante (futuro cenário reativo) |
| `tile_platform_endcap_l/r` | 6×12 | Acabamento das pontas da laje fina (v0.4) |

### F5 — Variação de tiles (quebra a repetição do setor; wave OpenCode: variação por sala/seed)
| Item | Spec |
|---|---|
| `tile_industrial_floor_b` | 48×48 seamless, variação orgânica diferente da A |
| `tile_industrial_wall_b` | 48×48 seamless |
| `tile_grate_floor` | 48×48 (piso gradeado p/ poços verticais, opcional) |

### F6 — Granada e itens de mão (fecha o arsenal v0.1 em arte)
| Item | Spec |
|---|---|
| `weapon_grenade_world` | 12×16 (já existe `fx_grenade` — unificar/renomear com o OpenCode) |
| `item_medkit_world` ver F3 | — |

## 2) Ordem, cota e integração
1. **F1** (facções: ~2 gerações de folha + recolors) → junto com a wave OpenCode que faz `Enemy.ts` consumir o catálogo (os inimigos deixam de ser procedurais — maior salto visual do jogo).
2. **F2** (props: 1–2 folhas conjuntas) → wave de procgen de props + barricada frágil/porta do cofre com arte.
3. **F3+F4** (loot + FX: 1 folha cada) → waves de wiring curtas.
4. **F5** (tiles B) → wave pequena de variação por seed.
5. Recolors sempre por script (cota zero). Specs travadas ANTES de gerar (tabelas acima; pivots finais medidos na arte).
6. Ao concluir cada família: avisar o orquestrador → bateria (48+ assets: dims/alpha/Lab/smoke) + quórum de visão + **print final para o dono**.

## 3) Não gerar ainda
Biomas 2–4, classes de armas futuras (7 classes do GDD são pós-validação), pets, chefes, mutantes — tudo isso é pós-vertical-slice por roadmap.
