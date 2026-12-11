import { describe, it, expect } from 'vitest';
import { validateApelidosInput } from './validateApelidos.js';

describe('validateApelidosInput', () => {
  it('aceita salvar e remover válidos', () => {
    expect(validateApelidosInput({
      salvar: [{ chave: 'transferencia pix enviada renilde', descricao: 'Diarista', categoria: 'Moradia' }, { chave: 'uber trip', descricao: 'Uber' }],
      remover: ['manaira'],
    })).toBeNull();
  });

  it('recusa lote vazio ou fora do formato', () => {
    expect(validateApelidosInput({})).toBe('Nada para salvar');
    expect(validateApelidosInput({ salvar: 'x' })).toBe('Formato inválido');
  });

  it('recusa chave não normalizada (maiúscula, número, acento)', () => {
    for (const chave of ['Uber', 'uber 123', 'padaria são joão', '']) {
      expect(validateApelidosInput({ salvar: [{ chave, descricao: 'x' }] })).toBe('Chave inválida');
    }
    expect(validateApelidosInput({ remover: ['Uber'] })).toBe('Chave inválida');
  });

  it('recusa descrição vazia ou longa demais, e categoria inválida', () => {
    expect(validateApelidosInput({ salvar: [{ chave: 'a', descricao: '   ' }] })).toBe('Descrição inválida');
    expect(validateApelidosInput({ salvar: [{ chave: 'a', descricao: 'x'.repeat(201) }] })).toBe('Descrição inválida');
    expect(validateApelidosInput({ salvar: [{ chave: 'a', descricao: 'ok', categoria: '' }] })).toBe('Categoria inválida');
  });

  it('limita o tamanho do lote', () => {
    const remover = Array.from({ length: 501 }, () => 'a');
    expect(validateApelidosInput({ remover })).toMatch(/Máximo/);
  });
});
