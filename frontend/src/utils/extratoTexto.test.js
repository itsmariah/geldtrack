import { describe, it, expect } from 'vitest'
import { parseExtratoLinhas } from './extratoTexto'

const resumo = t => ({ data: t.data, tipo: t.tipo, valor: t.valor, descricao: t.descricao })

describe('parseExtratoLinhas — conta com colunas Valor | Saldo (estilo Mercado Pago)', () => {
  const linhas = [
    'EXTRATO DE CONTA',
    'Período: 01-11-2026 a 30-11-2026',
    'Saldo inicial: R$ 1.000,00',
    'Data Descrição ID da operação Valor Saldo',
    '01-11-2026 Transferência Pix recebida Maria Silva 91234567890 R$ 250,00 R$ 1.250,00',
    '03-11-2026 Pagamento com QR Pix Padaria 91234567891 R$ -32,50 R$ 1.217,50',
    '05-11-2026 Rendimentos 91234567892 R$ 0,87 R$ 1.218,37',
    '10-11-2026 Pagamento de conta Enel 91234567893 R$ -189,90 R$ 1.028,47',
    'Página 1 de 2',
    'Saldo final: R$ 1.028,47',
  ]

  it('lê data, valor com sinal e descrição sem o ID da operação', () => {
    const txs = parseExtratoLinhas(linhas)
    expect(txs.map(resumo)).toEqual([
      { data: '2026-11-01', tipo: 'receita', valor: 250, descricao: 'Transferência Pix recebida Maria Silva' },
      { data: '2026-11-03', tipo: 'despesa', valor: 32.5, descricao: 'Pagamento com QR Pix Padaria' },
      { data: '2026-11-05', tipo: 'receita', valor: 0.87, descricao: 'Rendimentos' },
      { data: '2026-11-10', tipo: 'despesa', valor: 189.9, descricao: 'Pagamento de conta Enel' },
    ])
  })

  it('usa o penúltimo valor (não o saldo) como valor da transação', () => {
    const txs = parseExtratoLinhas(linhas)
    expect(txs.every(t => t.valor < 1000)).toBe(true)
  })

  it('marca tudo como selecionado e sugere uma categoria', () => {
    const [t] = parseExtratoLinhas(linhas)
    expect(t.selected).toBe(true)
    expect(typeof t.categoria).toBe('string')
  })
})

describe('parseExtratoLinhas — valores sem sinal', () => {
  it('descobre se entrou ou saiu pela variação do saldo', () => {
    const txs = parseExtratoLinhas([
      '01/10/2026 SALDO ANTERIOR 500,00',
      '02/10/2026 COMPRA CARTAO MERCADO 120,00 380,00',
      '04/10/2026 TED RECEBIDA EMPRESA 2.000,00 2.380,00',
    ])
    expect(txs.map(t => [t.tipo, t.valor])).toEqual([['despesa', 120], ['receita', 2000]])
  })

  it('entende sufixo D/C', () => {
    const txs = parseExtratoLinhas([
      '02/10/2026 TARIFA PACOTE 25,90 D',
      '03/10/2026 DEPOSITO 300,00 C',
    ])
    expect(txs.map(t => t.tipo)).toEqual(['despesa', 'receita'])
  })

  it('entende valor negativo entre parênteses', () => {
    const [t] = parseExtratoLinhas(['02/10/2026 SAQUE (200,00)'])
    expect(t).toMatchObject({ tipo: 'despesa', valor: 200 })
  })
})

describe('parseExtratoLinhas — fatura de cartão', () => {
  it('aceita "05 MAR" e "05/03" sem ano, pegando o ano do documento', () => {
    const txs = parseExtratoLinhas([
      'Fatura com vencimento em 15/04/2026',
      '05 MAR iFood *Restaurante 45,90',
      '07/03 Uber *Trip 18,40',
      '10 MAR Estorno Loja X -30,00',
    ])
    expect(txs.map(resumo)).toEqual([
      { data: '2026-03-05', tipo: 'despesa', valor: 45.9, descricao: 'iFood *Restaurante' },
      { data: '2026-03-07', tipo: 'despesa', valor: 18.4, descricao: 'Uber *Trip' },
      { data: '2026-03-10', tipo: 'receita', valor: 30, descricao: 'Estorno Loja X' },
    ])
  })
})

describe('parseExtratoLinhas — descrição quebrada em várias linhas', () => {
  it('junta a continuação à transação de cima, mas não cola rodapé', () => {
    const txs = parseExtratoLinhas([
      '01-11-2026 Transferência Pix enviada R$ -50,00 R$ 950,00',
      'João da Silva',
      '02-11-2026 Compra Loja R$ -10,00 R$ 940,00',
      'Página 1 de 1',
      'Ouvidoria 0800 123 4567',
    ])
    expect(txs[0].descricao).toBe('Transferência Pix enviada João da Silva')
    expect(txs[1].descricao).toBe('Compra Loja')
  })
})

describe('parseExtratoLinhas — erros', () => {
  it('avisa quando não acha nenhuma transação', () => {
    expect(() => parseExtratoLinhas(['Relatório anual', 'Sem movimentações'])).toThrow(/Não encontramos transações/)
  })

  it('ignora datas inválidas', () => {
    expect(() => parseExtratoLinhas(['45/13/2026 Algo 10,00'])).toThrow()
  })

  it('não confunde número de documento (sem vírgula) com valor', () => {
    const [t] = parseExtratoLinhas(['01/10/2026 BOLETO 12345678 99,90'])
    expect(t.valor).toBe(99.9)
  })
})
