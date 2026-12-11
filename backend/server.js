require('dotenv').config();

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET não definido. Configure essa variável de ambiente antes de iniciar o servidor.');
  process.exit(1);
}

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const authRoutes = require('./routes/auth');
const transactionRoutes = require('./routes/transactions');
const reportsRoutes = require('./routes/reports');
const metasRoutes = require('./routes/metas');
const orcamentosRoutes = require('./routes/orcamentos');
const recorrenciasRoutes = require('./routes/recorrencias');
const contasRoutes = require('./routes/contas');
const transferenciasRoutes = require('./routes/transferencias');
const openFinanceRoutes = require('./routes/openFinance');
const categoriasRoutes = require('./routes/categorias');
const familiaRoutes = require('./routes/familia');
const cambioRoutes = require('./routes/cambio');
const eventosRoutes = require('./routes/eventos');
const gruposRoutes = require('./routes/grupos');
const resumosRoutes = require('./routes/resumos');
const apelidosRoutes = require('./routes/apelidos');

const app = express();
const PORT = process.env.PORT || 3001;

// Atrás de um proxy (Render), req.ip seria sempre o IP do proxy — e todos os limites de
// tentativas por IP (login, cadastro, esqueci a senha) virariam um contador ÚNICO pra
// todos os usuários: 10 logins errados de qualquer pessoa bloqueariam o login de todos.
// TRUST_PROXY = número de proxies confiáveis na frente do app. Em produção, 2: o app web
// chama a API pelo proxy /api da Vercel (frontend/vercel.json), que repassa ao Render —
// a Vercel grava o IP do usuário no X-Forwarded-For e o proxy do Render acrescenta o IP
// da Vercel. Com 1, todo mundo apareceria com o IP da Vercel.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

app.use(helmet());

// In Electron, requests come from file:// (origin: null), so allow all local origins
const corsOrigin = process.env.ELECTRON === 'true'
  ? true
  : (process.env.FRONTEND_URL || 'http://localhost:5173')
app.use(cors({ origin: corsOrigin }));
// Guarda os bytes crus do corpo: a assinatura do webhook da Pluggy é calculada sobre
// eles (ver utils/pluggyWebhookSignature.js), não sobre o JSON re-serializado.
app.use(express.json({ limit: '5mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/metas', metasRoutes);
app.use('/api/orcamentos', orcamentosRoutes);
app.use('/api/recorrencias', recorrenciasRoutes);
app.use('/api/contas', contasRoutes);
app.use('/api/transferencias', transferenciasRoutes);
app.use('/api/open-finance', openFinanceRoutes);
app.use('/api/categorias', categoriasRoutes);
app.use('/api/familia', familiaRoutes);
app.use('/api/cambio', cambioRoutes);
app.use('/api/eventos', eventosRoutes);
app.use('/api/grupos', gruposRoutes);
app.use('/api/resumos', resumosRoutes);
app.use('/api/apelidos', apelidosRoutes);

app.listen(PORT, () => {
  console.log(`GeldTrack API rodando em http://localhost:${PORT}`);
});
