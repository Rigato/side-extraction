/**
 * Medidas do collider do operador (px). Módulo puro, sem Phaser, para que a
 * geometria do agachamento seja coberta por testes de Node.
 *
 * O collider em pé (20×78) é o mesmo volume físico dos inimigos humanoides
 * (`HUMANOID_COLLIDER` em `enemies/enemyProportions.ts`); só o operador
 * agacha, por isso o `crouchHeight` vive aqui e não no esquema compartilhado
 * dos humanoides.
 *
 * `crouchHeight = 44` (1 bloco de 48 px com 4 px de folga). Numa passagem real
 * de 1 bloco — degrau de 48 px sob teto a 96 px do piso — a faixa de pés que
 * atravessa sem encostar no teto nem no degrau tem largura
 * `gap - crouchHeight` = 4 px. Validado no navegador com um degrau sintético
 * (topo 452, teto 404, corpo 44): o player sobe, pousa no degrau e mantém o
 * agachamento. Ainda sobram 52 px de folga nos túneis de 96 px.
 *
 * Nota de diagnóstico (v0.3.1): a "quina" da seed 42 NÃO é um degrau. O tile de
 * parede #22 (sala main-5) ocupa x=144..624, y=1056..1104 e sua base é o mesmo
 * y do topo do "degrau" (1104); o vão é zero para qualquer crouchHeight. O
 * "teto" #76 (base 1056) só cobre x≥624. Ver o relatório do WP-B.
 */
export const PLAYER_PHYSICS = {
  width: 20,
  height: 78,
  crouchHeight: 44,
} as const;
