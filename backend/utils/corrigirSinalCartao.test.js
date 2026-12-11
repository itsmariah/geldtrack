import { describe, it, expect } from 'vitest';
import { planejarCorrecao, MOTIVO } from './corrigirSinalCartao.js';

const tx = (id, tipo, valor, historico = []) => ({ id, tipo, valor, data: '2026-11-01', descricao: '', historico });

describe('planejarCorrecao', () => {
  it('inverte o tipo de cada transação e o sinal do saldoInicial', () => {
    const [plano] = planejarCorrecao([{
      id: 1, nome: 'Cartão', saldoInicial: 600,
      transacoes: [tx(10, 'receita', 300), tx(11, 'despesa', 100)],
    }]);
    expect(plano.inverter.map(t => [t.id, t.tipoNovo])).toEqual([[10, 'despesa'], [11, 'receita']]);
    expect(plano.corrigirSaldo).toBe(true);
    expect(plano.saldoInicialNovo).toBe(-600);
  });

  it('é idempotente: rodar de novo não inverte o que já foi corrigido, nem o saldo', () => {
    const marcada = [{ alteracoes: [{ campo: 'tipo', de: 'receita', para: 'despesa', motivo: MOTIVO }] }];
    const [plano] = planejarCorrecao([{
      id: 1, nome: 'Cartão', saldoInicial: -600,
      transacoes: [tx(10, 'despesa', 300, marcada), tx(11, 'receita', 100, marcada)],
    }]);
    expect(plano.inverter).toEqual([]);
    expect(plano.jaCorrigidas).toBe(2);
    expect(plano.corrigirSaldo).toBe(false);
    expect(plano.saldoInicialNovo).toBe(-600);
  });

  it('não mexe em transação cujo tipo a pessoa já trocou à mão — só lista pra revisão', () => {
    const editada = [{ alteracoes: [{ campo: 'tipo', de: 'receita', para: 'despesa' }] }];
    const [plano] = planejarCorrecao([{
      id: 1, nome: 'Cartão', saldoInicial: 0,
      transacoes: [tx(10, 'despesa', 300, editada), tx(11, 'receita', 50)],
    }]);
    expect(plano.editadasAMao.map(t => t.id)).toEqual([10]);
    expect(plano.inverter.map(t => t.id)).toEqual([11]);
  });

  it('ignora edição de outros campos (categoria) ao decidir', () => {
    const editada = [{ alteracoes: [{ campo: 'categoria', de: 'Outros', para: 'Mercado' }] }];
    const [plano] = planejarCorrecao([{ id: 1, nome: 'C', saldoInicial: 0, transacoes: [tx(10, 'receita', 30, editada)] }]);
    expect(plano.inverter.map(t => t.id)).toEqual([10]);
  });

  it('pula transação de valor zero e não mexe no saldo de conta sem transações', () => {
    const [comZero, vazia] = planejarCorrecao([
      { id: 1, nome: 'A', saldoInicial: 100, transacoes: [tx(10, 'receita', 0)] },
      { id: 2, nome: 'B', saldoInicial: 250, transacoes: [] },
    ]);
    expect(comZero.inverter).toEqual([]);
    expect(comZero.corrigirSaldo).toBe(false);
    expect(vazia.corrigirSaldo).toBe(false);
  });

  it('aceita valor em Decimal/string vindo do Prisma', () => {
    const [plano] = planejarCorrecao([{ id: 1, nome: 'C', saldoInicial: '120.50', transacoes: [tx(10, 'receita', '19.90')] }]);
    expect(plano.inverter).toHaveLength(1);
    expect(plano.saldoInicialNovo).toBe(-120.5);
  });
});
