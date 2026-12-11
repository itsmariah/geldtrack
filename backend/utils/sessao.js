// Sessão de login num cookie httpOnly: o JavaScript da página não consegue ler o token,
// então um script malicioso injetado na página (XSS) não tem como copiá-lo e usar depois,
// de outro lugar. Na web o frontend chama a API pelo mesmo site (proxy /api da Vercel —
// ver frontend/vercel.json), por isso o cookie é "first-party" e funciona até no Safari.
//
// Continua aceitando "Authorization: Bearer" para:
// - o app desktop (Electron), que carrega a página via file:// e guarda o token como antes;
// - quem ainda está com a versão antiga do app em cache (PWA com atualização por aviso):
//   o token antigo segue valendo até expirar (7 dias) ou a pessoa atualizar, quando o
//   frontend novo troca o token por um cookie (POST /api/auth/sessao).

const COOKIE_SESSAO = 'geldtrack_sessao';
const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000; // igual ao expiresIn do JWT

// Cabeçalho que o frontend manda em toda requisição (services/api.js). Um formulário ou
// <img> de outro site não consegue mandar cabeçalho próprio, e um fetch de outro site com
// ele esbarra no CORS — então exigir esse cabeçalho nas requisições autenticadas por
// cookie que alteram dados fecha a porta pra CSRF (junto com o SameSite=Lax).
const CABECALHO_APP = 'x-requested-with';

const opcoesCookie = req => ({
  httpOnly: true,
  // Atrás do proxy do Render, req.secure depende do "trust proxy" (TRUST_PROXY).
  secure: req.secure || process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/api',
});

function iniciarSessao(req, res, token) {
  res.cookie(COOKIE_SESSAO, token, { ...opcoesCookie(req), maxAge: VALIDADE_MS });
}

function encerrarSessao(req, res) {
  res.clearCookie(COOKIE_SESSAO, opcoesCookie(req));
}

function lerCookie(req, nome) {
  const cabecalho = req.headers.cookie;
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() !== nome) continue;
    try { return decodeURIComponent(parte.slice(i + 1).trim()); } catch { return null; }
  }
  return null;
}

// De onde veio o token desta requisição. O cabeçalho tem prioridade: o Electron manda os
// dois quando o backend embutido também deixou um cookie.
function tokenDaRequisicao(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return { token: auth.slice(7), via: 'cabecalho' };
  const cookie = lerCookie(req, COOKIE_SESSAO);
  if (cookie) return { token: cookie, via: 'cookie' };
  return { token: null, via: null };
}

const veioDoApp = req => Boolean(req.headers[CABECALHO_APP]);

// O token vai no corpo da resposta só pra quem precisa guardá-lo: o Electron, e a versão
// antiga do app (que não manda o cabeçalho do app). O frontend web novo nunca o recebe.
const devolverTokenNoCorpo = req => process.env.ELECTRON === 'true' || !veioDoApp(req);

module.exports = {
  COOKIE_SESSAO,
  iniciarSessao,
  encerrarSessao,
  tokenDaRequisicao,
  veioDoApp,
  devolverTokenNoCorpo,
};
