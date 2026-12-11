// Corrige as transações de cartão de crédito importadas pela Pluggy antes da correção de
// sinal (compra no cartão tinha virado receita, estorno/pagamento tinha virado despesa, e o
// saldoInicial do cartão ficou com o sinal trocado). Detalhes em utils/corrigirSinalCartao.js.
//
// Uso (na pasta backend, com o DATABASE_URL do banco a corrigir):
//   node scripts/corrigirSinalCartao.js --ate 2026-12-11T15:00:00Z            ← só mostra (não grava nada)
//   node scripts/corrigirSinalCartao.js --ate 2026-12-11T15:00:00Z --aplicar  ← grava
//
// --ate (obrigatório): quando a versão corrigida entrou no ar. Transações importadas DEPOIS
//   disso já vieram com o sinal certo e ficam de fora. Se a correção ainda não foi pro ar,
//   use o horário atual — e rode o script logo depois do deploy.
// --sem-saldo: corrige só as transações, sem mexer no saldoInicial (use se você já ajustou o
//   saldo inicial do cartão à mão).
//
// Seguro rodar mais de uma vez: cada transação corrigida ganha um registro no histórico
// ("Tipo: Receita → Despesa") que impede inverter de novo. Transações cujo tipo você já
// trocou à mão não são tocadas — só listadas pra conferência.
const prisma = require('../database/db');
const { planejarCorrecao, MOTIVO } = require('../utils/corrigirSinalCartao');

function lerArgs(argv) {
  const args = { aplicar: argv.includes('--aplicar'), semSaldo: argv.includes('--sem-saldo'), ate: null };
  const i = argv.indexOf('--ate');
  if (i !== -1 && argv[i + 1]) args.ate = new Date(argv[i + 1]);
  return args;
}

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function main() {
  const { aplicar, semSaldo, ate } = lerArgs(process.argv.slice(2));
  if (!ate || Number.isNaN(ate.getTime())) {
    console.error('Informe --ate <data e hora em que a correção entrou no ar>, ex: --ate 2026-12-11T15:00:00Z');
    process.exit(1);
  }

  console.log(aplicar ? '== APLICANDO a correção ==' : '== SIMULAÇÃO (nada será gravado; use --aplicar para gravar) ==');
  console.log(`Transações importadas antes de ${ate.toISOString()}\n`);

  const contas = await prisma.conta.findMany({
    where: { tipo: 'cartao', pluggyAccountId: { not: null } },
    select: {
      id: true, nome: true, instituicao: true, saldoInicial: true, usuarioId: true,
      transacoes: {
        where: { pluggyTransactionId: { not: null }, createdAt: { lt: ate } },
        select: { id: true, tipo: true, valor: true, data: true, descricao: true, historico: { select: { alteracoes: true } } },
        orderBy: { data: 'asc' },
      },
    },
  });

  if (contas.length === 0) {
    console.log('Nenhum cartão importado pela Pluggy encontrado. Nada a corrigir.');
    return;
  }

  const planos = planejarCorrecao(contas);
  let totalInvertidas = 0;

  for (const plano of planos) {
    const { conta, inverter, editadasAMao, jaCorrigidas } = plano;
    const corrigirSaldo = plano.corrigirSaldo && !semSaldo;
    console.log(`Conta #${conta.id} "${conta.nome}"${conta.instituicao ? ` (${conta.instituicao})` : ''} — usuário ${conta.usuarioId}`);
    console.log(`  transações a inverter: ${inverter.length}  |  já corrigidas antes: ${jaCorrigidas}  |  tipo trocado à mão (puladas): ${editadasAMao.length}`);
    for (const t of inverter.slice(0, 5)) {
      console.log(`    ${t.data}  ${brl(t.valor).padStart(12)}  ${t.tipo} → ${t.tipoNovo}  ${t.descricao}`);
    }
    if (inverter.length > 5) console.log(`    ... e mais ${inverter.length - 5}`);
    for (const t of editadasAMao) {
      console.log(`    [conferir à mão] #${t.id} ${t.data} ${brl(t.valor)} está como ${t.tipo}: ${t.descricao}`);
    }
    if (corrigirSaldo) {
      console.log(`  saldo inicial: ${brl(plano.saldoInicialAtual)} → ${brl(plano.saldoInicialNovo)}`);
    } else if (plano.corrigirSaldo && semSaldo) {
      console.log(`  saldo inicial: mantido em ${brl(plano.saldoInicialAtual)} (--sem-saldo)`);
    }
    console.log('');

    if (!aplicar || (inverter.length === 0 && !corrigirSaldo)) continue;

    const paraDespesa = inverter.filter(t => t.tipoNovo === 'despesa').map(t => t.id);
    const paraReceita = inverter.filter(t => t.tipoNovo === 'receita').map(t => t.id);

    // Tudo da conta numa transação só: ou corrige a conta inteira, ou nada.
    await prisma.$transaction([
      prisma.transacao.updateMany({ where: { id: { in: paraDespesa } }, data: { tipo: 'despesa' } }),
      prisma.transacao.updateMany({ where: { id: { in: paraReceita } }, data: { tipo: 'receita' } }),
      prisma.transacaoHistorico.createMany({
        data: inverter.map(t => ({
          transacaoId: t.id,
          alteracoes: [{ campo: 'tipo', de: t.tipo, para: t.tipoNovo, motivo: MOTIVO }],
        })),
      }),
      ...(corrigirSaldo ? [prisma.conta.update({ where: { id: conta.id }, data: { saldoInicial: plano.saldoInicialNovo } })] : []),
    ]);
    totalInvertidas += inverter.length;
  }

  console.log(aplicar
    ? `Pronto: ${totalInvertidas} transação(ões) corrigida(s).`
    : 'Simulação concluída. Confira acima e rode de novo com --aplicar para gravar.');
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
