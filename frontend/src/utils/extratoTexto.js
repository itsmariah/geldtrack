import { guessCategory } from './categoriaInteligente'

// Lê transações a partir das LINHAS de texto de um extrato em PDF (ver extratoPdf.js, que
// extrai essas linhas). Não existe um formato padrão de extrato em PDF: cada banco monta o
// seu. Por isso é heurística, não um parser exato. Uma transação é uma linha que começa com
// uma data e tem pelo menos um valor em dinheiro. O resultado sempre passa pela prévia,
// onde dá pra desmarcar e corrigir antes de importar.
//
// Formatos cobertos:
// - Data: 05/03/2026, 05-03-2026, 05.03.26 e, em fatura de cartão, 05/03 ou "05 MAR"
//   (o ano vem da primeira data completa do documento).
// - Valor: 1.234,56 com ou sem "R$", sinal "-" (antes ou depois do R$), parênteses ou
//   sufixo D/C.
// - Colunas "Valor | Saldo" (ex: Mercado Pago): com dois ou mais valores na linha, o
//   penúltimo é o valor da transação e o último o saldo. Quando o valor vem sem sinal,
//   a variação do saldo diz se entrou ou saiu.
// - Fatura de cartão: o sinal é o contrário do extrato de conta. Compra vem sem sinal
//   (é despesa) e "-30,00" é estorno/pagamento (crédito). Detectado pela palavra "fatura".

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 }

const RE_DATA_COMPLETA = /^(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})\b/
const RE_DATA_CURTA = /^(\d{2})[/.-](\d{2})(?![/.-]?\d)/
const RE_DATA_MES_NOME = /^(\d{2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s*(?:de\s+)?(\d{4}))?\b/i

// Dinheiro: sinal opcional (antes ou depois de "R$"), número no formato brasileiro com
// vírgula decimal (exige ",dd" — é o que separa valor de números de documento/ID), e
// sufixo D/C opcional.
const RE_VALOR = /(\(?)([-−+]?)\s*(?:R\$\s*)?([-−+]?)\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(\)?)(?:\s*([DC])(?![a-zà-ú]))?/gi

// Linhas que têm data e/ou valor, mas não são transação (resumo, saldo, cabeçalho).
const RE_LINHA_IGNORADA = /\b(saldo\s+(inicial|final|anterior|do\s+dia|em|dispon[ií]vel|total)|saldo\b\s*$|total\s+(de\s+)?(entradas|sa[ií]das|d[eé]bitos|cr[eé]ditos|da\s+fatura)|^\s*total\b|per[ií]odo|vencimento|limite\s+(dispon|total)|pagamento\s+m[ií]nimo)/i
// Linhas sem data que não devem ser coladas na descrição da transação anterior.
const RE_NAO_CONTINUACAO = /(p[aá]gina|data\s+(da\s+)?(descri|lan[cç]))|extrato|cpf|cnpj|ag[eê]ncia|ouvidoria|sac\b|0800|www\.|https?:|@|^\s*(data|descri[cç][aã]o|valor|saldo|id da opera)/i

const MAX_LINHAS_CONTINUACAO = 2
const MAX_TAMANHO_CONTINUACAO = 60

function anoCompleto(ano) {
  if (ano.length === 4) return Number(ano)
  return 2000 + Number(ano)
}

function dataValida(ano, mes, dia) {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

// Procura uma data no começo da linha. Devolve { data, resto } ou null.
function lerData(linha, anoPadrao) {
  let m = linha.match(RE_DATA_COMPLETA)
  if (m) {
    const data = dataValida(anoCompleto(m[3]), Number(m[2]), Number(m[1]))
    return data ? { data, resto: linha.slice(m[0].length) } : null
  }
  m = linha.match(RE_DATA_MES_NOME)
  if (m) {
    const ano = m[3] ? Number(m[3]) : anoPadrao
    const data = dataValida(ano, MESES[m[2].toLowerCase().slice(0, 3)], Number(m[1]))
    return data ? { data, resto: linha.slice(m[0].length) } : null
  }
  m = linha.match(RE_DATA_CURTA)
  if (m) {
    const data = dataValida(anoPadrao, Number(m[2]), Number(m[1]))
    return data ? { data, resto: linha.slice(m[0].length) } : null
  }
  return null
}

function lerValores(texto) {
  const valores = []
  for (const m of texto.matchAll(RE_VALOR)) {
    const [bruto, abreParen, sinalAntes, sinalDepois, numero, fechaParen, dc] = m
    const absoluto = Number(numero.replace(/\./g, '').replace(',', '.'))
    const sinal = sinalAntes || sinalDepois
    let negativo = null // null = sem indicação de sinal
    if (sinal === '-' || sinal === '−' || (abreParen && fechaParen) || dc?.toUpperCase() === 'D') negativo = true
    else if (sinal === '+' || dc?.toUpperCase() === 'C') negativo = false
    valores.push({ absoluto, negativo, porDC: Boolean(dc), inicio: m.index, fim: m.index + bruto.length })
  }
  return valores
}

function limparDescricao(texto) {
  return texto
    .replace(/R\$/g, ' ')
    .replace(/\b\d{8,}\b/g, ' ') // IDs de operação/autenticação (ex: "ID da operação" no Mercado Pago)
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, '')
    .trim()
}

// Último recurso quando nem o sinal nem o saldo dizem a direção do dinheiro.
const RE_PALAVRAS_RECEITA = /\b(recebid[oa]|recebimento|dep[oó]sito|rendimento|estorno|reembolso|cr[eé]dito\s+em\s+conta|sal[aá]rio|resgate|devolu[cç][aã]o|cashback)\b/i

function inferirAno(linhas) {
  for (const linha of linhas) {
    const m = linha.match(/\b\d{2}[/.-]\d{2}[/.-](\d{4})\b/) || linha.match(/\b(20\d{2})\b/)
    if (m) return Number(m[1])
  }
  return new Date().getFullYear()
}

export function parseExtratoLinhas(linhas) {
  const anoPadrao = inferirAno(linhas)
  const fatura = linhas.some(l => /\bfatura\b/i.test(l))
  const transacoes = []
  let saldoAnterior = null
  let ultima = null
  let continuacoes = 0

  for (const linhaCrua of linhas) {
    const linha = linhaCrua.replace(/\s+/g, ' ').trim()
    if (!linha) continue

    const comData = lerData(linha, anoPadrao)
    const valores = comData ? lerValores(comData.resto) : []

    if (!comData || valores.length === 0) {
      // Linha sem data+valor: pode ser o pedaço de baixo de uma descrição que quebrou linha.
      if (ultima && !comData && valores.length === 0 && continuacoes < MAX_LINHAS_CONTINUACAO
        && linha.length <= MAX_TAMANHO_CONTINUACAO && !RE_NAO_CONTINUACAO.test(linha) && !RE_LINHA_IGNORADA.test(linha)) {
        const extra = limparDescricao(linha)
        if (extra) ultima.descricao = `${ultima.descricao} ${extra}`.trim()
        continuacoes++
      } else {
        // Qualquer outra coisa (cabeçalho, rodapé, troca de página) encerra a descrição.
        ultima = null
      }
      continue
    }

    const { data, resto } = comData
    const descricaoCrua = resto.slice(0, valores[0].inicio)

    if (RE_LINHA_IGNORADA.test(descricaoCrua) || RE_LINHA_IGNORADA.test(linha)) {
      // "Saldo do dia 05/03 ... 1.234,56" — não é transação, mas o saldo ajuda a inferir o sinal da próxima.
      const saldo = valores[valores.length - 1]
      saldoAnterior = saldo.negativo ? -saldo.absoluto : saldo.absoluto
      ultima = null
      continue
    }

    const temSaldo = valores.length >= 2
    const valor = temSaldo ? valores[valores.length - 2] : valores[0]
    const saldo = temSaldo ? valores[valores.length - 1] : null
    const saldoAtual = saldo ? (saldo.negativo ? -saldo.absoluto : saldo.absoluto) : null

    if (valor.absoluto === 0) continue

    let negativo = valor.negativo
    // Na fatura, "-" (ou parênteses) marca crédito: estorno, pagamento da fatura.
    if (fatura && !temSaldo && negativo === true && !valor.porDC) negativo = false
    if (negativo === null && saldoAtual !== null && saldoAnterior !== null) {
      const variacao = Math.round((saldoAtual - saldoAnterior) * 100) / 100
      if (Math.abs(Math.abs(variacao) - valor.absoluto) < 0.01) negativo = variacao < 0
    }
    const descricao = limparDescricao(descricaoCrua)
    if (negativo === null) negativo = !RE_PALAVRAS_RECEITA.test(descricao)
    if (saldoAtual !== null) saldoAnterior = saldoAtual

    const tipo = negativo ? 'despesa' : 'receita'
    ultima = {
      _key: `pdf-${transacoes.length}`,
      tipo,
      valor: valor.absoluto,
      data,
      descricao,
      categoria: guessCategory(descricao, tipo),
      selected: true,
    }
    continuacoes = 0
    transacoes.push(ultima)
  }

  // A categoria foi chutada só com a primeira linha da descrição — refaz com a completa.
  for (const t of transacoes) t.categoria = guessCategory(t.descricao, t.tipo)

  if (transacoes.length === 0) {
    throw new Error('Não encontramos transações neste PDF. Se for um extrato escaneado (imagem) ou um formato muito diferente, tente exportar em OFX ou CSV.')
  }
  return transacoes
}
