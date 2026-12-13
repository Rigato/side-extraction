# Plano de Lote de Assets v2 — Antigravity

> **Status:** documento oficial de criação de assets em lote (2026-12-10), aprovado pelo usuário via orquestrador. **Substitui o plano v1** (`./docs/plano-batch-assets-antigravity.md`, mantido como histórico) para efeito de sequência de trabalho; as regras de aceitação v1 §1 foram ABSORVIDAS aqui na íntegra (§0) e ampliadas.
> **Âncora de estilo:** `weapon_smg` (raw em `art-raw/weapons/smg_raw.jpg`, final em `public/assets/weapons/smg.png`) — aprovada em QA técnico e visual; anexar como referência em TODOS os prompts de geração.
> **Registro do incidente do rig (2026-12-10):** as peças vieram de uma folha bruta em escalas relativas erradas; o fatiamento redimensionou cada peça e **deslocou as juntas dentro dos quadros**, enquanto os pivots/sockets do catálogo ficaram nas posições dos placeholders — o personagem montou com as partes "voando". O lado OpenCode **recalibrou o catálogo** (commit `fde87bf`) medindo as âncoras reais em cada PNG. Lição absorvida: **catálogo e arte têm que ser medidos juntos, sempre**.

---

## 0) Diretrizes obrigatórias (absorvidas — valem para TUDO daqui em diante)

1. **Dimensões exatas** das entradas do catálogo (`width`/`height` px, sem escala).
2. **Alpha real:** zero pixels `#FF00FF` residuais; anti-alias suave com halo mínimo (descontaminar bordas no chroma key); sem serrilhado grosseiro.
3. **Preenchimento ≥90%** do quadro declarado pela silhueta opaca.
4. **Convenção:** ortográfico lateral apontando para a DIREITA, iluminação neutra, sem sombra no chão, sem fundo, sem pixel art, sem gradiente fotográfico — 2D limpo e fosco, paleta 70/25/5 do GDD.
5. **Legibilidade na resolução final** (julgar a 100%, não ampliado; simplificar o desenho em vez de reduzir arte complexa).
6. **Chaves de arma = id da arma no código.**
7. **Âncoras medidas na arte real (regra do incidente):** todo PNG de rig/peça articulada só é aprovado se `pivot` e `sockets` do catálogo forem **medidos no PNG final** (juntas anatômicas: pescoço, ombro, quadril, joelho, cotovelo, mão, pontos de contato). NUNCA reutilizar âncoras de placeholder. O catálogo atual do operador (`char_operator_*`, commit `fde87bf`) É a referência calibrada — **se você regenerar qualquer peça, meça e atualize pivot/sockets no mesmo commit**.
8. **Folhas brutas em escala relativa correta** (ex.: rig humanoide com cabeça 26 / tronco 28 / pernas 26 NA MESMA ESCALA), para o fatiamento não distorcer âncoras relativas.
9. **Validação por asset (a bateria, sem exceção):** `npm run test:run` (guardião `available:true ⇒ PNG existe`) → `npm run dev` + `/?lab=1` (card deve mostrar **LOADED**; clicar no card e conferir pivot amarelo e sockets ciano DENTRO da arte) → `npm run smoke:run` (0 erros de console) → **rig/peças articuladas: screenshot do Lab com marcadores para o QA de visão do orquestrador (screenshot de cena escura NÃO aprova rig)**.
10. **Evolução do pipeline:** estenda `scripts/assets/slice_batch.py` para, no corte, **emitir as âncoras medidas** (bbox opaco por peça + sugestões de junta) ao lado de cada PNG — corta erro humano e acelera a calibração.
11. **Quota:** famílias em folhas conjuntas; recolors por script local (cota zero); nunca gerar antes de travar as specs (tabelas abaixo).

---

## 1) ETAPA 1 — Corrigir os erros atuais (faça PRIMEIRO; cota pequena)

Ordem por impacto:

| # | Correção | Detalhe | Aceitação |
|---|---|---|---|
| 1.1 | **Costura do joelho (~1 px)** | Base da coxa (`leg_upper`) mais larga que o topo da canela (`leg_lower`) — costura escura no joelho em jogo. Alinhar as larguras no desenho (ajustar o traço, não o quadro). | Junta do joelho sem costura escura em `/?lab=1` e na raid; **se regenerar as peças, re-medir âncoras (regra 7) e atualizar o catálogo no mesmo commit**. |
| 1.2 | **Costura visível no pescoço (ELIMINAR, não suavizar)** | `head.png` ↔ `torso.png`: a emenda flush (pivots exatos) deixa a linha dupla de anti-alias numa faixa escura de ~2 px que lê como "cabeça flutuando" em cena escura — o dono reprovou. Técnicas válidas (escolha uma): (a) **cores casadas na junta** — a última linha do colarinho usa EXATAMENTE a cor da primeira linha do pescoço do tronco (emenda invisível mesmo flush); ou (b) **overlap desenhado** — o colarinho avança 2–3 px sobre o peito do tronco por trás (a cabeça renderiza NA FRENTE do tronco), com as âncoras recalibradas no mesmo commit (neck do head sobe para a linha do overlap) mantendo a altura total em 80 px (compense no desenho interno da peça, não no quadro). | **Aceitação: zoom 4× na junta em `/?lab=1` — nenhuma faixa escura entre colarinho e tronco; altura total segue 80 px.** Aproveite e aplique a mesma regra ao joelho (item 1.1). |
| 1.3 | **Ferrugem repetitiva do piso** | `industrial_floor.png`: a mancha de ferrugem repete idêntica a cada tile. Redesenhar com variação interna orgânica e bordas que emendam sem padrão óbvio (o jogo repete o MESMO tile — a variação tem que vir de dentro dele). | Grade 3×3 no Lab/emenda sem "carimbo" visível. |
| 1.4 | **Halo de anti-alias** | Bordas com fantasma escuro esverdeado (notado na SMG; minimizar em tudo que regenerar). | Inspeção em zoom 8×: halo ≤1 px. |
| 1.5 | *(Opcional)* **`weapon_smg` stock** | Ajuste fino de 0,5 px (`stock` de (3,10) para (3.5,10)) alinha a coronha ao ombro recalibrado — ~2 px de folga no grip. Só se for trivial. | Mão cobre o grip na raid com mira 0°. |

**Entrega da Etapa 1:** avise o orquestrador — ele repete a bateria de QA (canvas + Lab com marcadores + raid + visão) antes de liberar a Etapa 2.

---

## 2) ETAPA 2 — Próximo lote (mais generoso)

Todos os itens abaixo já podem ser gerados e **aparecem imediatamente no Asset Lab** (`/?lab=1`) para validação; o consumo em *gameplay* (inimigos em cena, mods na arma, props no setor, ícones na UI) depende da wave OpenCode de integração que o orquestrador abre em seguida — gerar agora adianta o pipeline e valida a arte cedo.

### L2A — Rigs das duas facções (maior impacto: inimigos em toda cena)
GDD §5: humanoides variam por **paleta, equipamento e acessórios**; mesmo esquema 80 px / 3 cabeças do operador.
- **Sucateiro (`char_scavenger_*`)**: 7 peças — **recolor por script** (cota zero) do rig do operador em paleta oliva/ferrugem surrada + **2 peças novas com identidade**: cabeça encapuzada (26×26) e torso com remendos/strap (30×28), desenhadas do zero.
- **Soldado Corporativo (`char_corporate_*`)**: 7 peças — recolor cinza-azulado frio + cabeça com capacete/visor vermelho emissivo (26×26) e torso com colete placa (30×28).
- **Âncoras medidas em cada PNG final (regra 7); os recolors herdam as âncoras calibradas do operador** — as peças novas (cabeças/torsos) precisam de medição própria (pescoço/ombro/quadril/costas).

### L2B — Mods de armas (5; encaixam nos sockets já calibrados das armas)
| Chave sugerida | Dim sugerida | Encaixa no socket |
|---|---|---|
| `mod_silencer` | 14×8 | `muzzle` |
| `mod_compensator` | 10×8 | `muzzle` |
| `mod_optic_basic` | 12×8 | `optic` |
| `mod_grip_tactical` | 8×8 | `underbarrel` |
| `mod_mag_extended` | 8×14 | `magazine` |
Pivot na **base do encaixe** (onde encosta na arma); fosco, paleta da âncora SMG. (O `weapon_pistol` não tem socket `underbarrel`/`stock` — os mods de `magazine`/`optic`/`muzzle` valem para ele.)

### L2C — Props de mundo industrial (4; enriquecem o setor)
| Chave sugerida | Dim sugerida | Pivot | Nota |
|---|---|---|---|
| `prop_barrel` | 36×48 | (18,48) base no chão | Barril de óleo — futuro elemento inflamável (spec §4); órfãos/marcas de ferrugem |
| `prop_pipes` | 48×24 | (24,24) base | Tubulação vertical de parede |
| `prop_light_fixture` | 48×12 | (24,0) teto | Luminária fluorescente fria (a luz 25% da regra 70/25/5) |
| `prop_vent_duct` | 48×24 | (24,0) teto | Duto de ventilação com grade |

### L2D — Efeitos e itens de cena (3)
| Chave sugerida | Dim | Pivot | Nota |
|---|---|---|---|
| `fx_grenade` | 12×16 | (6,8) centro | Projétil da granada em voo (a entidade `Grenade` consome quando a wave abrir) |
| `fx_extraction_beacon` | 24×48 | (12,48) base | Beacon de extração, ciano emissivo (GDD: ciano = extração/high-tech) |
| `fx_explosion_flash` | 48×48 | (24,24) centro | Clarão âmbar (1 frame de pico; o flicker fica por código) |

### L2E — Ícones de itens/UI (8; para a wave de UI React)
32×32, fundo transparente, leitura instantânea: `icon_medkit`, `icon_grenade`, `icon_keycard`, `icon_ammo_9mm`, `icon_ammo_12g`, `icon_scrap`, `icon_electronics`, `icon_body_armor`. Estilo "terminal industrial": traço âmbar/verde-fosforescente sobre formas escuras (a UI React consome quando a wave abrir).

### Ordem e cota
1. **Etapa 1 primeiro** (fecha qualidade; ~2-3 gerações).
2. L2A (2 peças novas por facção + recolors por script = 4 gerações de arte + cota zero nos recolors) → L2B (1 folha conjunta com os 5 mods) → L2C (1 folha conjunta com os 4 props) → L2D + L2E (1 folha cada).
3. Ao concluir cada família: **avise o orquestrador** — bateria de QA + commit de checkpoint + (para consumo em gameplay) a wave OpenCode correspondente.

## 3) Não gerar ainda (travado até aviso)
Nada de biomas novos, armas de classes futuras (7 classes do GDD são pós-validação), pets, chefes. O escopo acima cobre o v0.1/v0.5 planejado; o resto depende de decisões de design ainda não tomadas.
