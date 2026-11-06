import { vi, describe, it, expect } from 'vitest';
import { limparDados, normalizarItens, amanhaDe } from './limparDados.js';
import { expectedOccurrenceDates } from './materializeRecorrencias.js';

const familiaId = 1;
const where = { familiaId };
const HOJE = '2026-11-06';

// tx falso: cada model com os métodos usados, respondendo "vazio" por padrão.
function fakeTx() {
  const modelos = ['transacao', 'transferencia', 'recorrencia', 'meta', 'orcamento', 'evento', 'conta', 'conexaoBancaria'];
  const tx = {};
  for (const m of modelos) {
    tx[m] = {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({}),
    };
  }
  return tx;
}

const limpar = (tx, ...itens) => limparDados(tx, { familiaId, usuarioId: 7, itens: normalizarItens(itens), hojeStr: HOJE });

describe('normalizarItens', () => {
  it('recusa pedido vazio, que não é lista ou com item desconhecido', () => {
    expect(normalizarItens([])).toBeNull();
    expect(normalizarItens('transacoes')).toBeNull();
    expect(normalizarItens(undefined)).toBeNull();
    expect(normalizarItens(['transacoes', 'grupos'])).toBeNull();
  });

  it('contas leva junto transações e recorrências', () => {
    expect([...normalizarItens(['contas'])].sort()).toEqual(['contas', 'recorrencias', 'transacoes']);
  });

  it('não acrescenta nada aos outros itens', () => {
    expect([...normalizarItens(['metas'])]).toEqual(['metas']);
  });
});

describe('amanhaDe', () => {
  it('atravessa fim de mês e de ano', () => {
    expect(amanhaDe('2026-11-06')).toBe('2026-11-07');
    expect(amanhaDe('2026-02-28')).toBe('2026-03-01');
    expect(amanhaDe('2026-12-31')).toBe('2027-01-01');
  });
});

describe('limparDados', () => {
  it('apaga só o que foi escolhido', async () => {
    const tx = fakeTx();

    await limpar(tx, 'metas');

    expect(tx.meta.deleteMany).toHaveBeenCalledWith({ where });
    for (const m of ['transacao', 'transferencia', 'recorrencia', 'orcamento', 'evento', 'conta', 'conexaoBancaria']) {
      expect(tx[m].deleteMany).not.toHaveBeenCalled();
    }
    expect(tx.recorrencia.updateMany).not.toHaveBeenCalled();
  });

  it('transações levam as transferências, mantêm as contas e liberam o aviso de orçamento', async () => {
    const tx = fakeTx();

    const itemIds = await limpar(tx, 'transacoes');

    expect(tx.transacao.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.transferencia.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.orcamento.updateMany).toHaveBeenCalledWith({ where, data: { ultimaNotificacaoMes: null } });
    expect(tx.conta.deleteMany).not.toHaveBeenCalled();
    expect(tx.conta.create).not.toHaveBeenCalled();
    expect(itemIds).toEqual([]);
  });

  it('limpar transações mantém as recorrências, recomeçando amanhã', async () => {
    const tx = fakeTx();

    await limpar(tx, 'transacoes');

    expect(tx.recorrencia.deleteMany).not.toHaveBeenCalled();
    expect(tx.recorrencia.updateMany).toHaveBeenCalledWith({
      where: { familiaId, dataInicio: { lt: '2026-11-07' } },
      data: { dataInicio: '2026-11-07' },
    });
  });

  it('recorrência já encerrada fica pausada e sem data de fim', async () => {
    const tx = fakeTx();

    await limpar(tx, 'transacoes');

    expect(tx.recorrencia.updateMany).toHaveBeenCalledWith({
      where: { familiaId, dataInicio: { lt: '2026-11-07' }, dataFim: { lt: '2026-11-07' } },
      data: { dataInicio: '2026-11-07', dataFim: null, ativa: false },
    });
  });

  it('a data nova impede a recorrência de recriar o que foi apagado, inclusive a de hoje', () => {
    const regra = { dataInicio: amanhaDe(HOJE), diaDoMes: 6, dataFim: null };
    expect(expectedOccurrenceDates(regra, HOJE)).toEqual([]);
    expect(expectedOccurrenceDates(regra, '2026-12-06')).toEqual(['2026-12-06']);
  });

  it('limpar recorrências sem as transações não mexe nas transações', async () => {
    const tx = fakeTx();

    await limpar(tx, 'recorrencias');

    expect(tx.recorrencia.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.transacao.deleteMany).not.toHaveBeenCalled();
  });

  it('contas: apaga conexões e contas, cria a conta padrão zerada e devolve os itens a revogar', async () => {
    const tx = fakeTx();
    tx.conexaoBancaria.findMany.mockResolvedValue([{ pluggyItemId: 'item-1' }, { pluggyItemId: 'item-2' }]);

    const itemIds = await limpar(tx, 'contas');

    expect(tx.conexaoBancaria.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.transacao.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.recorrencia.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.conta.deleteMany).toHaveBeenCalledWith({ where });
    expect(tx.conta.create).toHaveBeenCalledWith({
      data: { usuarioId: 7, familiaId, nome: 'Conta principal', tipo: 'corrente', saldoInicial: 0 },
    });
    expect(itemIds).toEqual(['item-1', 'item-2']);
  });

  it('tudo: apaga todos os tipos, sem reiniciar recorrências nem atualizar orçamentos apagados', async () => {
    const tx = fakeTx();

    await limpar(tx, 'transacoes', 'recorrencias', 'metas', 'orcamentos', 'eventos', 'contas');

    for (const m of ['transacao', 'transferencia', 'recorrencia', 'meta', 'orcamento', 'evento', 'conexaoBancaria', 'conta']) {
      expect(tx[m].deleteMany).toHaveBeenCalledWith({ where });
    }
    expect(tx.recorrencia.updateMany).not.toHaveBeenCalled();
    expect(tx.orcamento.updateMany).not.toHaveBeenCalled();
    expect(tx.conta.create).toHaveBeenCalledTimes(1);
  });
});
