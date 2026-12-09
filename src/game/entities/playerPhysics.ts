/**
 * Medidas do collider do operador (px). Módulo puro, sem Phaser, para que a
 * geometria do agachamento seja coberta por testes de Node.
 *
 * O collider em pé (20×78) é o mesmo volume físico dos inimigos humanoides
 * (`HUMANOID_COLLIDER` em `enemies/enemyProportions.ts`); só o operador
 * agacha, por isso o `crouchHeight` vive aqui e não no esquema compartilhado
 * dos humanoides.
 *
 * `crouchHeight = 47` (1 bloco de 48 px com 1 px de folga). O alvo de design é
 * "caber em 1 bloco": o caso crítico é subir um degrau de 48 px sob um teto a
 * 96 px do piso, onde sobram exatamente 48 px livres acima do degrau
 * (48 + 48 = 96). Com 48 exatos a cabeça encosta no teto no mesmo frame em que
 * os pés alcançam o degrau; como as posições do Arcade são floats, qualquer
 * fração de pixel vira sobreposição e pode travar no lábio do teto
 * (`World.intersects` usa comparações estritas). O 1 px de folga elimina o
 * encaixe exato sem mudar a leitura de "1 bloco".
 */
export const PLAYER_PHYSICS = {
  width: 20,
  height: 78,
  crouchHeight: 47,
} as const;
