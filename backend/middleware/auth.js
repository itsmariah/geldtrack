const jwt = require('jsonwebtoken');
const prisma = require('../database/db');
const { tokenDaRequisicao, veioDoApp } = require('../utils/sessao');

const JWT_SECRET = process.env.JWT_SECRET;
const METODOS_SEGUROS = ['GET', 'HEAD', 'OPTIONS'];

async function authMiddleware(req, res, next) {
  // Token no cookie de sessão (web) ou no cabeçalho Authorization (Electron e versão
  // antiga do app) — ver utils/sessao.js.
  const { token, via } = tokenDaRequisicao(req);
  if (!token) {
    return res.status(401).json({ error: 'Token não fornecido' });
  }
  // Proteção contra CSRF: o navegador manda o cookie sozinho, então requisição que altera
  // dados autenticada por cookie precisa provar que veio do próprio app. 403 (não 401):
  // 401 faz o front deslogar.
  if (via === 'cookie' && !METODOS_SEGUROS.includes(req.method) && !veioDoApp(req)) {
    return res.status(403).json({ error: 'Requisição recusada' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

    // Confere que o token ainda corresponde à versão atual do usuário — trocar a
    // senha incrementa tokenVersion, invalidando qualquer token emitido antes disso.
    // Já aproveita esse mesmo SELECT pra resolver a família atual — sem round-trip extra,
    // e sempre atualizado (trocar de família não exige logout, diferente de trocar senha).
    const user = await prisma.usuario.findUnique({
      where: { id: decoded.id },
      select: { tokenVersion: true, familiaId: true, papelFamilia: true },
    });
    if (!user || user.tokenVersion !== decoded.tokenVersion) {
      return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
    }

    req.userId = decoded.id;
    req.familiaId = user.familiaId;
    req.papelFamilia = user.papelFamilia;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido ou expirado' });
  }
}

module.exports = authMiddleware;
