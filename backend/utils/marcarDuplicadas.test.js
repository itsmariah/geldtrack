import { describe, it, expect } from 'vitest';
import { marcarDuplicadas } from './marcarDuplicadas.js';

describe('marcarDuplicadas', () => {
  it('marca a linha com mesma data, tipo e valor, devolvendo a descrição já lançada', () => {
    const novas = [
      { data: '2026-11-03', tipo: 'despesa', valor: 32.5 },
      { data: '2026-11-04', tipo: 'despesa', valor: 10 },
    ];
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: '32.50', descricao: 'Padaria' }];
    expect(marcarDuplicadas(novas, existentes)).toEqual([{ indice: 0, descricaoExistente: 'Padaria' }]);
  });

  it('ignora a descrição — banco e lançamento manual escrevem diferente', () => {
    const novas = [{ data: '2026-11-03', tipo: 'despesa', valor: 50 }];
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 50, descricao: 'almoço' }];
    expect(marcarDuplicadas(novas, existentes)).toHaveLength(1);
  });

  it('não marca quando muda o tipo, a data ou um centavo', () => {
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 50, descricao: '' }];
    expect(marcarDuplicadas([{ data: '2026-11-03', tipo: 'receita', valor: 50 }], existentes)).toEqual([]);
    expect(marcarDuplicadas([{ data: '2026-11-04', tipo: 'despesa', valor: 50 }], existentes)).toEqual([]);
    expect(marcarDuplicadas([{ data: '2026-11-03', tipo: 'despesa', valor: 50.01 }], existentes)).toEqual([]);
  });

  it('respeita a quantidade: 2 iguais no arquivo e 1 já lançada → só 1 marcada', () => {
    const novas = [
      { data: '2026-11-05', tipo: 'despesa', valor: 8 },
      { data: '2026-11-05', tipo: 'despesa', valor: 8 },
    ];
    const existentes = [{ data: '2026-11-05', tipo: 'despesa', valor: 8, descricao: 'Café' }];
    expect(marcarDuplicadas(novas, existentes).map(d => d.indice)).toEqual([0]);
  });

  it('compara valores sem erro de ponto flutuante', () => {
    const novas = [{ data: '2026-11-05', tipo: 'despesa', valor: 0.1 + 0.2 }];
    const existentes = [{ data: '2026-11-05', tipo: 'despesa', valor: '0.30', descricao: '' }];
    expect(marcarDuplicadas(novas, existentes)).toHaveLength(1);
  });
});
