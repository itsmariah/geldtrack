// Descobre quais transações de um extrato (OFX/PDF) já existem na conta — pra prévia da
// importação marcar e desmarcar essas linhas, evitando importar o mesmo extrato duas vezes
// (ou um período que se sobrepõe a outro já importado).
//
// "Mesma transação" = mesma data, mesmo tipo e mesmo valor (centavo a centavo). A descrição
// fica de fora de propósito: o banco e quem lançou à mão quase nunca escrevem igual ("PIX
// ENVIADO FULANO" vs "almoço"). Isso pode marcar uma transação diferente com mesmo valor
// no mesmo dia; por isso a prévia só sugere (desmarca), e a pessoa pode marcar de volta.
//
// Conta multiplicidade: dois cafés de R$ 8,00 no mesmo dia no arquivo e um só já lançado
// → só um dos dois é marcado como existente.

function chave({ data, tipo, valor }) {
  return `${data}|${tipo}|${Math.round(Number(valor) * 100)}`;
}

// novas: [{ data, tipo, valor }] (na ordem da prévia); existentes: transações da conta
// Devolve [{ indice, descricaoExistente }] — índice da linha em "novas".
function marcarDuplicadas(novas, existentes) {
  const disponiveis = new Map();
  for (const e of existentes) {
    const k = chave(e);
    if (!disponiveis.has(k)) disponiveis.set(k, []);
    disponiveis.get(k).push(e);
  }

  const duplicadas = [];
  novas.forEach((t, indice) => {
    const fila = disponiveis.get(chave(t));
    if (fila && fila.length) {
      const existente = fila.shift(); // cada existente "casa" com uma linha só
      duplicadas.push({ indice, descricaoExistente: existente.descricao || '' });
    }
  });
  return duplicadas;
}

module.exports = { marcarDuplicadas };
