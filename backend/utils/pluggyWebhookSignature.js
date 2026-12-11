const crypto = require('crypto');

// A Pluggy assina cada webhook com o "signing secret" gerado no Dashboard (Applications >
// Configure > Webhooks). Cabeçalho: X-Pluggy-Signature: t=<unix segundos>,v1=<hex>, onde
// v1 = HMAC-SHA256("<t>.<corpo cru>", segredo). A assinatura é sobre os BYTES do corpo,
// não sobre o JSON re-serializado — por isso o server guarda req.rawBody.
const TOLERANCIA_SEGUNDOS = 5 * 60;

function parseCabecalho(cabecalho) {
  const partes = {};
  for (const pedaco of String(cabecalho || '').split(',')) {
    const [chave, ...resto] = pedaco.trim().split('=');
    if (chave && resto.length) partes[chave] = resto.join('=');
  }
  return partes;
}

function assinaturaPluggyValida({ cabecalho, rawBody, segredo, agora = Date.now() }) {
  if (!cabecalho || !rawBody || !segredo) return false;
  const { t, v1 } = parseCabecalho(cabecalho);
  const timestamp = Number(t);
  if (!Number.isFinite(timestamp) || !v1) return false;
  // Rejeita assinaturas velhas: sem isso, um webhook capturado poderia ser reenviado depois.
  if (Math.abs(agora / 1000 - timestamp) > TOLERANCIA_SEGUNDOS) return false;

  const esperado = crypto.createHmac('sha256', segredo).update(`${t}.`).update(rawBody).digest('hex');
  const a = Buffer.from(esperado, 'utf8');
  const b = Buffer.from(String(v1), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { assinaturaPluggyValida, TOLERANCIA_SEGUNDOS };
