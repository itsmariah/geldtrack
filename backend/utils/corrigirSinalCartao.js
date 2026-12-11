// Correção única para as transações de cartão de crédito importadas pela Pluggy ANTES da
// correção de sinal em mapPluggyTransaction.js. Até então, compra no cartão (amount positivo
// na Pluggy) virava receita e estorno/pagamento virava despesa; o saldoInicial do cartão
// também ficou com o sinal trocado. Executado por scripts/corrigirSinalCartao.js.
//
// Esta parte só DECIDE o que mudar (sem tocar no banco), pra poder ser testada.

// Marca gravada no histórico de cada transação corrigida. Serve pra duas coisas: a pessoa vê
// "Tipo: Receita → Despesa" no histórico da transação, e o script nunca inverte a mesma
// transação duas vezes (rodar de novo desfaria a correção).
const MOTIVO = 'correcao-sinal-cartao-pluggy';

const inverterTipo = (tipo) => (tipo === 'receita' ? 'despesa' : 'receita');

function jaCorrigida(historico) {
  return historico.some(h => Array.isArray(h.alteracoes) && h.alteracoes.some(a => a?.motivo === MOTIVO));
}

function tipoEditadoAMao(historico) {
  return historico.some(h => Array.isArray(h.alteracoes) && h.alteracoes.some(a => a?.campo === 'tipo' && a?.motivo !== MOTIVO));
}

// contas: [{ id, nome, saldoInicial, transacoes: [{ id, tipo, valor, data, descricao, historico: [{ alteracoes }] }] }]
// (só transações vindas da Pluggy e importadas antes da correção — o filtro é do script)
function planejarCorrecao(contas) {
  return contas.map(conta => {
    const inverter = [];
    const editadasAMao = [];
    let jaCorrigidas = 0;

    for (const t of conta.transacoes) {
      if (jaCorrigida(t.historico)) { jaCorrigidas++; continue; }
      // valor 0 não tem sinal: tanto o código antigo quanto o novo dão "receita"
      if (Number(t.valor) === 0) continue;
      // Se a pessoa já trocou o tipo pela tela, inverter de novo estragaria a correção dela.
      if (tipoEditadoAMao(t.historico)) { editadasAMao.push(t); continue; }
      inverter.push({ ...t, tipoNovo: inverterTipo(t.tipo) });
    }

    // saldoInicial antigo = saldo - Σamount; o certo = -saldo + Σamount = -(antigo). Só
    // inverte na primeira passada sobre a conta (nenhuma transação dela corrigida ainda) e
    // se ela tem transação importada — senão não há como saber se já foi corrigida.
    const saldoInicial = Number(conta.saldoInicial);
    const corrigirSaldo = jaCorrigidas === 0 && inverter.length > 0 && saldoInicial !== 0;

    return {
      conta,
      inverter,
      editadasAMao,
      jaCorrigidas,
      saldoInicialAtual: saldoInicial,
      saldoInicialNovo: corrigirSaldo ? -saldoInicial : saldoInicial,
      corrigirSaldo,
    };
  });
}

module.exports = { planejarCorrecao, MOTIVO, inverterTipo };
