/**
 * Medidas do collider do operador (px). Módulo puro, sem Phaser, para que a
 * geometria do agachamento seja coberta por testes de Node.
 *
 * O collider em pé (20×78) é o mesmo volume físico dos inimigos humanoides
 * (`HUMANOID_COLLIDER` em `enemies/enemyProportions.ts`); só o operador
 * agacha, por isso o `crouchHeight` vive aqui e não no esquema compartilhado
 * dos humanoides.
 *
 * `crouchHeight = 44` (1 bloco de 48 px com 4 px de folga). O alvo de design é
 * "caber em 1 bloco": o caso crítico é subir um degrau de 48 px sob um teto a
 * 96 px do piso, onde sobram exatamente 48 px livres acima do degrau
 * (48 + 48 = 96). A faixa de pés que atravessa sem encostar no teto nem no
 * degrau tem largura `48 - crouchHeight`; com menos folga o Arcade trava na
 * quina do teto por frações de pixel (QA da seed 42). Com 44 a faixa é de
 * 4 px — jogável com o controle aéreo pleno — e ainda sobra folga confortável
 * de 52 px nos túneis de 96 px.
 */
export const PLAYER_PHYSICS = {
  width: 20,
  height: 78,
  crouchHeight: 44,
} as const;
