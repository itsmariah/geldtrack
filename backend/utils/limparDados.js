// "Limpar dados" (perfil → zona de perigo): apaga em massa o que o dono da família escolher,
// sem mexer em quem é membro, nas categorias nem nos grupos (grupos são compartilhados com
// gente de fora da família). Roda dentro de um prisma.$transaction interativo — tudo ou nada.
// O texto de LimparDadosModal.jsx precisa acompanhar estas regras.
const { todayLocalStr, toDateStr } = require('./materializeRecorrencias');

const ITENS_LIMPAVEIS = ['transacoes', 'recorrencias', 'metas', 'orcamentos', 'eventos', 'contas'];

function amanhaDe(hojeStr) {
  const [ano, mes, dia] = hojeStr.split('-').map(Number);
  const amanha = new Date(ano, mes - 1, dia + 1);
  return toDateStr(amanha.getFullYear(), amanha.getMonth() + 1, amanha.getDate());
}

// Set com o que vai ser apagado, ou null se o pedido for inválido. Apagar as contas leva junto
// tudo o que depende delas em cascata — fica explícito aqui pra regra não depender do frontend.
function normalizarItens(itens) {
  if (!Array.isArray(itens) || itens.length === 0) return null;
  if (itens.some(item => !ITENS_LIMPAVEIS.includes(item))) return null;

  const selecionados = new Set(itens);
  if (selecionados.has('contas')) {
    selecionados.add('transacoes');
    selecionados.add('recorrencias');
  }
  return selecionados;
}

// ensureOccurrences recria toda ocorrência vencida que não existe mais, desde dataInicio.
// Por isso, ao limpar as transações, as regras que ficam passam a começar amanhã: hoje não
// serve, porque a ocorrência de hoje (que acabou de ser apagada) voltaria na hora. É a única
// situação em que dataInicio muda — nada do que ela ancorava existe mais.
// Regra já encerrada fica pausada e sem data de fim: dataFim antes de dataInicio seria
// recusada na próxima edição, e continuar ativa não faria sentido. Ao reativar, só gera
// lançamentos daí pra frente.
async function reiniciarRecorrencias(tx, familiaId, hojeStr) {
  const amanha = amanhaDe(hojeStr);
  await tx.recorrencia.updateMany({
    where: { familiaId, dataInicio: { lt: amanha }, dataFim: { lt: amanha } },
    data: { dataInicio: amanha, dataFim: null, ativa: false },
  });
  // Regras com início futuro ficam de fora: já não têm nada vencido pra recriar.
  await tx.recorrencia.updateMany({
    where: { familiaId, dataInicio: { lt: amanha } },
    data: { dataInicio: amanha },
  });
}

// Retorna os pluggyItemIds das conexões apagadas — a revogação na Pluggy é feita pela rota
// depois do commit (é uma chamada externa, não pode desfazer a transação se falhar).
async function limparDados(tx, { familiaId, usuarioId, itens, hojeStr = todayLocalStr() }) {
  let pluggyItemIds = [];

  if (itens.has('transacoes')) {
    await tx.transacao.deleteMany({ where: { familiaId } });
    // Sem as transações, os saldos só fariam sentido sem as transferências também.
    await tx.transferencia.deleteMany({ where: { familiaId } });
    // Sem isto, o aviso de orçamento estourado não sairia de novo neste mês.
    if (!itens.has('orcamentos')) {
      await tx.orcamento.updateMany({ where: { familiaId }, data: { ultimaNotificacaoMes: null } });
    }
  }

  if (itens.has('recorrencias')) {
    await tx.recorrencia.deleteMany({ where: { familiaId } });
  } else if (itens.has('transacoes')) {
    await reiniciarRecorrencias(tx, familiaId, hojeStr);
  }

  if (itens.has('metas')) await tx.meta.deleteMany({ where: { familiaId } });
  if (itens.has('orcamentos')) await tx.orcamento.deleteMany({ where: { familiaId } });
  if (itens.has('eventos')) await tx.evento.deleteMany({ where: { familiaId } });

  if (itens.has('contas')) {
    // A conexão vai junto: se ficasse, a próxima sincronização recriaria a conta do banco
    // com 90 dias de histórico.
    const conexoes = await tx.conexaoBancaria.findMany({ where: { familiaId }, select: { pluggyItemId: true } });
    pluggyItemIds = conexoes.map(c => c.pluggyItemId);
    await tx.conexaoBancaria.deleteMany({ where: { familiaId } });
    await tx.conta.deleteMany({ where: { familiaId } });
    // Toda transação exige uma conta e a família nunca fica sem nenhuma — mesma do cadastro.
    await tx.conta.create({
      data: { usuarioId, familiaId, nome: 'Conta principal', tipo: 'corrente', saldoInicial: 0 },
    });
  }

  return pluggyItemIds;
}

// Quantidades mostradas no modal antes de confirmar.
async function resumoDosDados(db, familiaId) {
  const where = { familiaId };
  const [transacoes, transferencias, recorrencias, metas, orcamentos, eventos, contas, conexoes, membros] = await Promise.all([
    db.transacao.count({ where }),
    db.transferencia.count({ where }),
    db.recorrencia.count({ where }),
    db.meta.count({ where }),
    db.orcamento.count({ where }),
    db.evento.count({ where }),
    db.conta.count({ where }),
    db.conexaoBancaria.count({ where }),
    db.usuario.count({ where }),
  ]);
  return { transacoes, transferencias, recorrencias, metas, orcamentos, eventos, contas, conexoes, membros };
}

module.exports = { limparDados, normalizarItens, resumoDosDados, amanhaDe, ITENS_LIMPAVEIS };
