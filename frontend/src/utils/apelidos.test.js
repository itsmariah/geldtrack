import { describe, it, expect } from 'vitest'
import { chaveApelido, aplicarApelidos, mudancasDeApelidos } from './apelidos'

const tx = (descricao, extra = {}) => ({ _key: descricao, tipo: 'despesa', valor: 10, data: '2026-11-01', descricao, categoria: 'Outros', selected: true, ...extra })

describe('chaveApelido', () => {
  it('ignora maiúsculas, acentos, números e pontuação', () => {
    expect(chaveApelido('UBER *TRIP 1234')).toBe(chaveApelido('Uber *trip 9876'))
    expect(chaveApelido('Transferência Pix enviada Renilde')).toBe('transferencia pix enviada renilde')
  })

  it('descarta descrições curtas demais', () => {
    expect(chaveApelido('Pi')).toBe('')
    expect(chaveApelido('123')).toBe('')
  })
})

describe('aplicarApelidos', () => {
  const apelidos = [
    { chave: 'renilde barros e silva', descricao: 'Diarista', categoria: 'Moradia' },
    { chave: 'manaira', descricao: 'Restaurante Manaíra', categoria: 'Categoria apagada' },
  ]

  it('troca a descrição, guarda o original e aplica a categoria lembrada', () => {
    const [t] = aplicarApelidos([tx('Renilde Barros E Silva')], apelidos, ['Moradia', 'Outros'])
    expect(t).toMatchObject({
      descricao: 'Diarista', _descricaoOriginal: 'Renilde Barros E Silva', categoria: 'Moradia', _catTocada: true,
      _apelido: { descricao: 'Diarista', categoria: 'Moradia' },
    })
  })

  it('não usa categoria que não existe mais', () => {
    const [t] = aplicarApelidos([tx('MANAIRA')], apelidos, ['Moradia', 'Outros'])
    expect(t.descricao).toBe('Restaurante Manaíra')
    expect(t.categoria).toBe('Outros')
    expect(t._catTocada).toBeUndefined()
  })

  it('deixa como está o que não tem apelido', () => {
    const linhas = [tx('Padaria')]
    expect(aplicarApelidos(linhas, apelidos, [])).toEqual(linhas)
    expect(aplicarApelidos(linhas, [], [])).toBe(linhas)
  })
})

describe('mudancasDeApelidos', () => {
  it('salva o que foi renomeado, com categoria só se escolhida', () => {
    const { salvar, remover } = mudancasDeApelidos([
      tx('Diarista', { _descricaoOriginal: 'Renilde Barros E Silva', _catTocada: true, categoria: 'Moradia' }),
      tx('Mercado', { _descricaoOriginal: 'drive Pagamento Super' }),
      tx('Padaria'),
    ])
    expect(salvar).toEqual([
      { chave: 'renilde barros e silva', descricao: 'Diarista', categoria: 'Moradia', textoExtrato: 'Renilde Barros E Silva' },
      { chave: 'drive pagamento super', descricao: 'Mercado', categoria: null, textoExtrato: 'drive Pagamento Super' },
    ])
    expect(remover).toEqual([])
  })

  it('apaga o apelido quando a pessoa volta ao texto do extrato', () => {
    const { salvar, remover } = mudancasDeApelidos([
      tx('Renilde Barros E Silva', { _descricaoOriginal: 'Renilde Barros E Silva', _apelido: { descricao: 'Diarista', categoria: null } }),
    ])
    expect(salvar).toEqual([])
    expect(remover).toEqual(['renilde barros e silva'])
  })

  it('não regrava apelido aplicado e mantido igual, mas regrava se o nome ou a categoria mudar', () => {
    const lembrado = { _descricaoOriginal: 'Renilde Barros', _apelido: { descricao: 'Diarista', categoria: 'Moradia' }, _catTocada: true, categoria: 'Moradia' }
    expect(mudancasDeApelidos([tx('Diarista', lembrado)]).salvar).toEqual([])
    expect(mudancasDeApelidos([tx('Faxina', lembrado)]).salvar).toEqual([{ chave: 'renilde barros', descricao: 'Faxina', categoria: 'Moradia', textoExtrato: 'Renilde Barros' }])
    expect(mudancasDeApelidos([tx('Diarista', { ...lembrado, categoria: 'Outros' })]).salvar).toHaveLength(1)
  })

  it('não salva descrição apagada nem original curto demais', () => {
    const { salvar, remover } = mudancasDeApelidos([
      tx('  ', { _descricaoOriginal: 'Renilde Barros' }),
      tx('Pix do aluguel', { _descricaoOriginal: 'Px' }),
    ])
    expect(salvar).toEqual([])
    expect(remover).toEqual([])
  })

  it('usa a categoria resolvida (ex: "Outros" com nome especificado)', () => {
    const { salvar } = mudancasDeApelidos(
      [tx('Diarista', { _descricaoOriginal: 'Renilde', _catTocada: true, categoria: 'Outros', customCategoria: 'Faxina' })],
      t => (t.categoria === 'Outros' && t.customCategoria ? t.customCategoria : t.categoria),
    )
    expect(salvar[0].categoria).toBe('Faxina')
  })
})
