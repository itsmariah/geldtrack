function toDateStr(date) {
  if (typeof date === 'string') return date.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

// Tipo de conta da Pluggy: BANK (corrente/poupança) ou CREDIT (cartão de crédito).
function isContaCartao(account) {
  return String(account?.type || '').toUpperCase().includes('CREDIT');
}

// Converte o "amount" da Pluggy pro sinal do app (positivo = entrou dinheiro, negativo =
// saiu). Em conta corrente a Pluggy já usa essa convenção. Em cartão de crédito é o
// contrário — o sinal segue a fatura: positivo é compra (aumenta o que se deve), negativo
// é pagamento/estorno (ver docs.pluggy.ai, "Sign convention for credit card transactions").
function valorNoSinalDoApp(amount, { cartao = false } = {}) {
  const valor = Number(amount);
  return cartao ? -valor : valor;
}

// Converte uma transação vinda da Pluggy pro formato de Transacao do app.
function mapPluggyTransaction(pluggyTx, { usuarioId, familiaId, contaId }, { cartao = false } = {}) {
  const valor = valorNoSinalDoApp(pluggyTx.amount, { cartao });
  return {
    usuarioId,
    familiaId,
    contaId,
    tipo: valor >= 0 ? 'receita' : 'despesa',
    valor: Math.abs(valor),
    categoria: pluggyTx.category || 'Outros',
    descricao: pluggyTx.description || '',
    data: toDateStr(pluggyTx.date),
    pluggyTransactionId: pluggyTx.id,
  };
}

module.exports = { mapPluggyTransaction, toDateStr, isContaCartao, valorNoSinalDoApp };
