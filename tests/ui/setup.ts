import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { gameBus } from '../../src/shared/gameBus';

// O GameBus é um singleton; cada teste começa sem retidos/listeners para que
// um overlay não herde o `inventory:state` ou o `run:ended` do anterior.
beforeEach(() => {
  gameBus.clear();
});

// Sem `globals: true`, o React Testing Library não registra cleanup sozinho.
afterEach(() => {
  cleanup();
  gameBus.clear();
});
