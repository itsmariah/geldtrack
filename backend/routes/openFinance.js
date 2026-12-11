const express = require('express');
const rateLimit = require('express-rate-limit');
const prisma = require('../database/db');
const authMiddleware = require('../middleware/auth');
const pluggyClient = require('../utils/pluggyClient');
const { sincronizarConexao } = require('../utils/syncOpenFinance');
const { assinaturaPluggyValida } = require('../utils/pluggyWebhookSignature');

const router = express.Router();

// Eventos que indicam dado novo no banco. Os de transação chegam sozinhos (sem um
// item/updated junto) quando só as transações mudam.
const EVENTOS_QUE_SINCRONIZAM = new Set(['item/updated', 'transactions/created', 'transactions/updated']);

let avisouSemSegredo = false;

async function processarWebhook({ event, itemId }) {
  if (!EVENTOS_QUE_SINCRONIZAM.has(event) || !itemId) return;
  // O payload é só um sinal: quem decide o que importar é o sincronizarConexao, que
  // busca o item direto na API da Pluggy (com a nossa API key).
  const conexao = await prisma.conexaoBancaria.findUnique({ where: { pluggyItemId: itemId } });
  if (conexao) await sincronizarConexao(conexao.id);
}

// Webhook: a Pluggy chama isso direto dos servidores deles, sem o JWT de nenhum
// usuário — por isso vem ANTES do authMiddleware, que só se aplica às rotas abaixo dele.
// Só funciona com uma URL pública (não localhost); em dev, o botão "Sincronizar agora"
// cobre o mesmo fluxo manualmente.
router.post('/webhook', (req, res) => {
  // Com PLUGGY_WEBHOOK_SECRET configurado, só aceita chamadas assinadas pela Pluggy.
  // 401 é um dos códigos que a Pluggy NÃO reenvia, então um request forjado não gera retry.
  const segredo = process.env.PLUGGY_WEBHOOK_SECRET;
  if (segredo) {
    const valida = assinaturaPluggyValida({ cabecalho: req.get('x-pluggy-signature'), rawBody: req.rawBody, segredo });
    if (!valida) return res.status(401).send();
  } else if (!avisouSemSegredo && process.env.NODE_ENV === 'production') {
    avisouSemSegredo = true;
    console.warn('PLUGGY_WEBHOOK_SECRET não configurado: o webhook da Pluggy aceita chamadas sem assinatura.');
  }

  // Responde antes de sincronizar: a Pluggy espera um 2XX em até 10s e reenvia se
  // passar disso — e uma sincronização com muitas transações pode demorar mais.
  res.status(200).send();

  processarWebhook(req.body || {}).catch(err => {
    console.error('Erro ao processar webhook da Pluggy:', err.message);
  });
});

router.use(authMiddleware);

const dataLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { error: 'Muitas requisições. Tente novamente em alguns minutos.' },
});
router.use(dataLimiter);

// Gera o connect token que o widget do Pluggy Connect usa no frontend
router.post('/connect-token', async (req, res) => {
  try {
    const webhookUrl = process.env.BACKEND_URL ? `${process.env.BACKEND_URL}/api/open-finance/webhook` : undefined;
    // createConnectToken(itemId?, options?) — itemId fica de fora aqui (só é usado pra
    // atualizar uma conexão já existente, não pra criar uma nova).
    const { accessToken } = await pluggyClient.createConnectToken(undefined, {
      clientUserId: String(req.userId),
      webhookUrl,
    });
    res.json({ accessToken });
  } catch (err) {
    // Erros da API da Pluggy são logados (não só um 500 genérico) porque, ao contrário
    // de uma falha de banco de dados, uma falha de integração externa costuma precisar
    // da mensagem real pra ser diagnosticada.
    console.error('Erro ao gerar connect token:', err.message);
    res.status(500).json({ error: 'Erro ao gerar token de conexão com o banco' });
  }
});

// Registra a conexão depois que o widget termina (onSuccess) e já dispara a primeira sincronização
router.post('/conexoes', async (req, res) => {
  try {
    const { pluggyItemId } = req.body;
    if (!pluggyItemId) return res.status(400).json({ error: 'pluggyItemId é obrigatório' });

    if (typeof pluggyItemId !== 'string') return res.status(400).json({ error: 'pluggyItemId inválido' });

    const item = await pluggyClient.fetchItem(pluggyItemId);

    // O connect token é gerado com clientUserId = id do usuário, e a Pluggy grava isso no
    // item. Conferir aqui impede que alguém registre o itemId de OUTRA pessoa (que só
    // precisaria do id) e importe as transações bancárias dela pra própria conta.
    if (String(item.clientUserId) !== String(req.userId)) {
      return res.status(403).json({ error: 'Esta conexão bancária não pertence a você' });
    }

    const existente = await prisma.conexaoBancaria.findUnique({ where: { pluggyItemId } });
    if (existente) {
      // Mesmo item registrado duas vezes (ex: onSuccess disparou de novo) — só sincroniza.
      if (existente.familiaId !== req.familiaId) return res.status(409).json({ error: 'Conexão já registrada' });
      const resultado = await sincronizarConexao(existente.id);
      return res.status(200).json({ id: existente.id, nomeConector: existente.nomeConector, ...resultado });
    }

    const conexao = await prisma.conexaoBancaria.create({
      data: {
        usuarioId: req.userId,
        familiaId: req.familiaId,
        pluggyItemId,
        nomeConector: item.connector?.name || 'Banco conectado',
        status: item.status,
      },
    });

    const resultado = await sincronizarConexao(conexao.id);
    res.status(201).json({ id: conexao.id, nomeConector: conexao.nomeConector, ...resultado });
  } catch (err) {
    console.error('Erro ao registrar conexão bancária:', err.message);
    res.status(500).json({ error: 'Erro ao registrar a conexão bancária' });
  }
});

// Lista as conexões bancárias da família
router.get('/conexoes', async (req, res) => {
  try {
    const conexoes = await prisma.conexaoBancaria.findMany({
      where: { familiaId: req.familiaId },
      orderBy: { createdAt: 'desc' },
      include: { contas: { select: { id: true, nome: true } } },
    });
    res.json(conexoes.map(c => ({
      id: c.id,
      nomeConector: c.nomeConector,
      status: c.status,
      erro: c.erro,
      ultimaSincronizacao: c.ultimaSincronizacao,
      contas: c.contas,
    })));
  } catch (err) {
    res.status(500).json({ error: 'Erro ao listar conexões bancárias' });
  }
});

// Sincronização manual — usada no botão "Sincronizar agora" (também é o único jeito de
// sincronizar em desenvolvimento local, já que o webhook precisa de uma URL pública)
router.post('/conexoes/:id/sincronizar', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const conexao = await prisma.conexaoBancaria.findFirst({ where: { id, familiaId: req.familiaId } });
    if (!conexao) return res.status(404).json({ error: 'Conexão não encontrada' });

    const resultado = await sincronizarConexao(id);
    res.json(resultado);
  } catch (err) {
    console.error('Erro ao sincronizar conexão bancária:', err.message);
    res.status(500).json({ error: 'Erro ao sincronizar com o banco' });
  }
});

// Remove a conexão — as contas e transações já importadas permanecem no histórico
router.delete('/conexoes/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const conexao = await prisma.conexaoBancaria.findFirst({ where: { id, familiaId: req.familiaId } });
    if (!conexao) return res.status(404).json({ error: 'Conexão não encontrada' });

    await prisma.conexaoBancaria.delete({ where: { id } });

    // Revoga o acesso na Pluggy também — sem isso o consentimento continuaria ativo lá
    // (e a Pluggy seguiria atualizando os dados do banco) mesmo com a conexão "excluída"
    // aqui. Falhar nisso não desfaz a exclusão local, só fica registrado no log.
    try { await pluggyClient.deleteItem(conexao.pluggyItemId); } catch (err) { console.error('Erro ao revogar item na Pluggy:', err.message); }
    res.status(204).send();
  } catch (err) {
    res.status(500).json({ error: 'Erro ao excluir a conexão bancária' });
  }
});

module.exports = router;
