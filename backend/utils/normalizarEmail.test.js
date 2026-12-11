import { describe, it, expect } from 'vitest';
const { normalizarEmail } = require('./normalizarEmail');

describe('normalizarEmail', () => {
  it('tira espaços das pontas e passa pra minúsculas', () => {
    expect(normalizarEmail('  Ana.Souza@Gmail.COM ')).toBe('ana.souza@gmail.com');
  });

  it('devolve undefined pra quem não é texto', () => {
    expect(normalizarEmail(undefined)).toBeUndefined();
    expect(normalizarEmail(null)).toBeUndefined();
    expect(normalizarEmail({ $ne: '' })).toBeUndefined();
  });
});
