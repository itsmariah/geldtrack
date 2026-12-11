// Valida o corpo de PUT /api/apelidos: { salvar: [{ chave, descricao, categoria?, textoExtrato? }], remover: [chave] }.
// A chave já chega normalizada pelo frontend (ver frontend/src/utils/apelidos.js) — aqui só
// conferimos formato e tamanho, pra ninguém gravar lixo ou textos enormes.

const MAX_ITENS = 500;
const MAX_CHAVE = 300;
const MAX_DESCRICAO = 200;
const MAX_CATEGORIA = 60;
const MAX_TEXTO_EXTRATO = 300;
const RE_CHAVE = /^[a-z ]+$/;

const textoValido = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function validateApelidosInput(body) {
  const { salvar = [], remover = [] } = body || {};
  if (!Array.isArray(salvar) || !Array.isArray(remover)) return 'Formato inválido';
  if (salvar.length + remover.length === 0) return 'Nada para salvar';
  if (salvar.length + remover.length > MAX_ITENS) return `Máximo de ${MAX_ITENS} itens por vez`;

  for (const item of salvar) {
    if (!item || !textoValido(item.chave, MAX_CHAVE) || !RE_CHAVE.test(item.chave)) return 'Chave inválida';
    if (!textoValido(item.descricao, MAX_DESCRICAO)) return 'Descrição inválida';
    if (item.categoria != null && !textoValido(item.categoria, MAX_CATEGORIA)) return 'Categoria inválida';
    if (item.textoExtrato != null && !textoValido(item.textoExtrato, MAX_TEXTO_EXTRATO)) return 'Texto do extrato inválido';
  }
  for (const chave of remover) {
    if (!textoValido(chave, MAX_CHAVE) || !RE_CHAVE.test(chave)) return 'Chave inválida';
  }
  return null;
}

module.exports = { validateApelidosInput, MAX_ITENS };
