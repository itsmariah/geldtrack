const express = require('express');
const rateLimit = require('express-rate-limit');
const prisma = require('../database/db');
const authMiddleware = require('../middleware/auth');
const { validateApelidosInput } = require('../utils/validateApelidos');

// Nomes que a família deu a descrições de extrato (ver model ApelidoDescricao). A prévia
// da importação busca a lista e aplica sozinha; ao importar, grava o que foi renomeado.
const router = express.Router();
router.use(authMiddleware);

const dataLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  message: { error: 'Muitas requisições. Tente novamente em alguns minutos.' },
});
router.use(dataLimiter);

const MAX_LISTAGEM = 5000;

// Todos os apelidos da família — a lista é pequena (um por nome renomeado) e a prévia
// precisa dela inteira pra casar com as linhas do extrato.
router.get('/', async (req, res) => {
  try {
    const apelidos = await prisma.apelidoDescricao.findMany({
      where: { familiaId: req.familiaId },
      select: { chave: true, descricao: true, categoria: true, textoExtrato: true },
      orderBy: { updatedAt: 'desc' },
      take: MAX_LISTAGEM,
    });
    res.json(apelidos);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao carregar os nomes lembrados' });
  }
});

// Grava (cria ou atualiza) e remove apelidos de uma vez — chamado depois de uma importação
// e pela lista de nomes lembrados no perfil (editar = salvar com a mesma chave).
router.put('/', async (req, res) => {
  try {
    const erro = validateApelidosInput(req.body);
    if (erro) return res.status(400).json({ error: erro });

    const { salvar = [], remover = [] } = req.body;
    // Mesma chave duas vezes no lote: vale a última (a linha mais abaixo na prévia).
    const porChave = new Map(salvar.map(a => [a.chave, a]));

    await prisma.$transaction([
      ...[...porChave.values()].map(a => {
        const dados = { descricao: a.descricao.trim(), categoria: a.categoria?.trim() || null };
        // Editar pelo perfil não manda o texto do extrato: mantém o que já estava gravado.
        if (a.textoExtrato) dados.textoExtrato = a.textoExtrato.trim();
        return prisma.apelidoDescricao.upsert({
          where: { familiaId_chave: { familiaId: req.familiaId, chave: a.chave } },
          create: { familiaId: req.familiaId, chave: a.chave, ...dados },
          update: dados,
        });
      }),
      ...(remover.length ? [prisma.apelidoDescricao.deleteMany({ where: { familiaId: req.familiaId, chave: { in: remover } } })] : []),
    ]);

    res.json({ salvos: porChave.size, removidos: remover.length });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao salvar os nomes lembrados' });
  }
});

module.exports = router;
