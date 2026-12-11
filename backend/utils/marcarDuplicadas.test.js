import { describe, it, expect } from 'vitest';
import { marcarDuplicadas, datasParaBuscar } from './marcarDuplicadas.js';

describe('marcarDuplicadas', () => {
  it('marca a linha com mesma data, tipo e valor, devolvendo a descrição já lançada', () => {
    const novas = [
      { data: '2026-11-03', tipo: 'despesa', valor: 32.5 },
      { data: '2026-11-04', tipo: 'despesa', valor: 10 },
    ];
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: '32.50', descricao: 'Padaria' }];
    expect(marcarDuplicadas(novas, existentes)).toEqual([{ indice: 0, descricaoExistente: 'Padaria', dataExistente: '2026-11-03' }]);
  });

  it('ignora a descrição — banco e lançamento manual escrevem diferente', () => {
    const novas = [{ data: '2026-11-03', tipo: 'despesa', valor: 50 }];
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 50, descricao: 'almoço' }];
    expect(marcarDuplicadas(novas, existentes)).toHaveLength(1);
  });

  it('não marca quando muda o tipo, um centavo, ou a data passa de 1 dia', () => {
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 50, descricao: '' }];
    expect(marcarDuplicadas([{ data: '2026-11-03', tipo: 'receita', valor: 50 }], existentes)).toEqual([]);
    expect(marcarDuplicadas([{ data: '2026-11-05', tipo: 'despesa', valor: 50 }], existentes)).toEqual([]);
    expect(marcarDuplicadas([{ data: '2026-11-01', tipo: 'despesa', valor: 50 }], existentes)).toEqual([]);
    expect(marcarDuplicadas([{ data: '2026-11-03', tipo: 'despesa', valor: 50.01 }], existentes)).toEqual([]);
  });

  it('aceita 1 dia de diferença para mais ou para menos, informando a data já lançada', () => {
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 50, descricao: 'Mercado' }];
    expect(marcarDuplicadas([{ data: '2026-11-04', tipo: 'despesa', valor: 50 }], existentes))
      .toEqual([{ indice: 0, descricaoExistente: 'Mercado', dataExistente: '2026-11-03' }]);
    expect(marcarDuplicadas([{ data: '2026-11-02', tipo: 'despesa', valor: 50 }], existentes)).toHaveLength(1);
  });

  it('atravessa virada de mês e de ano', () => {
    const existentes = [{ data: '2026-12-31', tipo: 'despesa', valor: 20, descricao: '' }];
    expect(marcarDuplicadas([{ data: '2027-01-01', tipo: 'despesa', valor: 20 }], existentes)).toHaveLength(1);
  });

  it('prefere o par de data exata: a linha do dia vizinho não rouba o par de outra', () => {
    // Arquivo: 04/11 e 03/11, mesmo valor. Já lançada: só a de 03/11.
    const novas = [
      { data: '2026-11-04', tipo: 'despesa', valor: 30 },
      { data: '2026-11-03', tipo: 'despesa', valor: 30 },
    ];
    const existentes = [{ data: '2026-11-03', tipo: 'despesa', valor: 30, descricao: '' }];
    expect(marcarDuplicadas(novas, existentes).map(d => d.indice)).toEqual([1]);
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

describe('datasParaBuscar', () => {
  it('inclui cada data e os dias vizinhos, sem repetir', () => {
    expect(datasParaBuscar(['2026-11-03', '2026-11-04']).sort())
      .toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
  });
});
