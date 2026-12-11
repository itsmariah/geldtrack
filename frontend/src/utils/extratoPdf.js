import { parseExtratoLinhas } from './extratoTexto'

// Extrai o texto de um PDF de extrato, no próprio navegador (o arquivo nunca sai do
// aparelho), e reconstrói as linhas da tabela. O PDF não tem "linhas" — só pedaços de texto
// soltos com coordenadas —, então agrupamos os pedaços pela altura (y) e ordenamos pelo x.
//
// O pdfjs (~1 MB) só é baixado quando alguém importa um PDF (import dinâmico), pra não
// pesar no carregamento do app.

const TOLERANCIA_Y = 3 // pontos: pedaços da mesma linha às vezes variam 1-2pt na altura

export class SenhaPdfError extends Error {
  constructor(senhaIncorreta) {
    super(senhaIncorreta ? 'Senha incorreta.' : 'Este PDF é protegido por senha.')
    this.name = 'SenhaPdfError' // o modal confere pelo nome: importar a classe puxaria este módulo pro bundle principal
    this.senhaIncorreta = senhaIncorreta
  }
}

let pdfjsPromise = null
function carregarPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.min.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    })
  }
  return pdfjsPromise
}

function agruparEmLinhas(itens) {
  const linhas = []
  for (const item of itens) {
    if (!item.str || !item.str.trim()) continue
    const x = item.transform[4]
    const y = item.transform[5]
    let linha = linhas.find(l => Math.abs(l.y - y) <= TOLERANCIA_Y)
    if (!linha) { linha = { y, pedacos: [] }; linhas.push(linha) }
    linha.pedacos.push({ x, texto: item.str })
  }
  // y cresce de baixo pra cima no PDF: ordem de leitura é y decrescente
  linhas.sort((a, b) => b.y - a.y)
  return linhas.map(l => l.pedacos.sort((a, b) => a.x - b.x).map(p => p.texto).join(' '))
}

export async function lerLinhasPdf(file, senha) {
  const pdfjs = await carregarPdfjs()
  const data = new Uint8Array(await file.arrayBuffer())
  let doc
  try {
    doc = await pdfjs.getDocument({ data, password: senha || undefined, isEvalSupported: false }).promise
  } catch (err) {
    if (err?.name === 'PasswordException') throw new SenhaPdfError(Boolean(senha))
    throw new Error('Não foi possível ler este PDF. Verifique se o arquivo não está corrompido.')
  }

  const linhas = []
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n)
    const { items } = await pagina.getTextContent()
    linhas.push(...agruparEmLinhas(items))
  }
  await doc.destroy()

  if (linhas.length === 0) {
    throw new Error('Este PDF não tem texto selecionável (provavelmente é uma imagem escaneada). Baixe o extrato direto do app do banco.')
  }
  return linhas
}

export async function parseExtratoPdf(file, senha) {
  return parseExtratoLinhas(await lerLinhasPdf(file, senha))
}
