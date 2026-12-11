// Descobre quais transações de um extrato (OFX/PDF) já existem na conta — pra prévia da
// importação marcar e desmarcar essas linhas, evitando importar o mesmo extrato duas vezes
// (ou um período que se sobrepõe a outro já importado).
//
// "Mesma transação" = mesmo tipo, mesmo valor (centavo a centavo) e data igual ou com até
// 1 dia de diferença — o banco às vezes registra no dia seguinte ao que a pessoa lançou à
// mão (compra no cartão que "cai" depois, Pix de madrugada). A descrição fica de fora de
// propósito: o banco e quem lançou à mão quase nunca escrevem igual ("PIX ENVIADO FULANO"
// vs "almoço"). Isso pode marcar uma transação diferente de mesmo valor em dias vizinhos;
// por isso a prévia só sugere (desmarca), e a pessoa pode marcar de volta.
//
// Conta multiplicidade: dois cafés de R$ 8,00 no mesmo dia no arquivo e um só já lançado
// → só um dos dois é marcado como existente.

const TOLERANCIA_DIAS = 1;

function deslocarData(data, dias) {
  const d = new Date(`${data}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// Todas as datas que podem casar com as do extrato (cada uma ± a tolerância) — usado pela
// rota pra buscar no banco só o necessário.
function datasParaBuscar(datas) {
  const todas = new Set();
  for (const data of datas) {
    for (let dias = -TOLERANCIA_DIAS; dias <= TOLERANCIA_DIAS; dias++) {
      const d = deslocarData(data, dias);
      if (d) todas.add(d);
    }
  }
  return [...todas];
}

function chave({ data, tipo, valor }) {
  return `${data}|${tipo}|${Math.round(Number(valor) * 100)}`;
}

// novas: [{ data, tipo, valor }] (na ordem da prévia); existentes: transações da conta
// Devolve [{ indice, descricaoExistente, dataExistente }] — índice da linha em "novas".
function marcarDuplicadas(novas, existentes) {
  const disponiveis = new Map();
  for (const e of existentes) {
    const k = chave(e);
    if (!disponiveis.has(k)) disponiveis.set(k, []);
    disponiveis.get(k).push(e);
  }

  const casadas = new Map(); // indice -> existente
  const tentar = (t, indice, data) => {
    const fila = disponiveis.get(chave({ ...t, data }));
    if (fila && fila.length) casadas.set(indice, fila.shift()); // cada existente casa com uma linha só
  };

  // 1ª passada: só data exata. Sem isso, uma linha do dia vizinho poderia "roubar" a
  // existente que é o par exato de outra linha, deixando essa outra sem marcar.
  novas.forEach((t, indice) => tentar(t, indice, t.data));

  // 2ª passada: as que sobraram, com ±1 dia (o dia anterior primeiro).
  novas.forEach((t, indice) => {
    for (let dias = 1; dias <= TOLERANCIA_DIAS && !casadas.has(indice); dias++) {
      for (const sinal of [-1, 1]) {
        if (casadas.has(indice)) break;
        const data = deslocarData(t.data, sinal * dias);
        if (data) tentar(t, indice, data);
      }
    }
  });

  return [...casadas.entries()]
    .sort(([a], [b]) => a - b)
    .map(([indice, e]) => ({ indice, descricaoExistente: e.descricao || '', dataExistente: e.data }));
}

module.exports = { marcarDuplicadas, datasParaBuscar, TOLERANCIA_DIAS };
