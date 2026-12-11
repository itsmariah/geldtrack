import { normalizarDescricao } from './categoriaInteligente'

// "Nomes lembrados" da importação de extrato: quando a pessoa renomeia uma descrição na
// prévia ("Transferência Pix enviada Renilde Barros E Silva" → "Diarista"), o nome fica
// salvo no servidor (por família — vale em todo aparelho) e é aplicado sozinho nas
// próximas importações. Ver backend/routes/apelidos.js.

// Chave da regra: a descrição do extrato normalizada (minúsculas, sem acento, número nem
// pontuação), pra "UBER *TRIP 1234" e "Uber *trip 9876" caírem na mesma regra. Curta demais
// vira chave vazia — "Pix" sozinho casaria com coisa demais.
export function chaveApelido(descricao) {
  const chave = normalizarDescricao(descricao)
  return chave.length >= 3 ? chave : ''
}

// Aplica os apelidos às linhas lidas do arquivo. A linha guarda o texto original
// (_descricaoOriginal) e o apelido aplicado (_apelido), pra prévia mostrar "nome lembrado",
// permitir voltar ao texto do extrato e, ao importar, só regravar o que mudou. A categoria
// lembrada só é usada se ainda existir.
export function aplicarApelidos(transacoes, apelidos, categoriasDisponiveis = []) {
  if (!apelidos?.length) return transacoes
  const porChave = new Map(apelidos.map(a => [a.chave, a]))
  return transacoes.map(t => {
    const apelido = porChave.get(chaveApelido(t.descricao))
    if (!apelido) return t
    const usaCategoria = apelido.categoria && categoriasDisponiveis.includes(apelido.categoria)
    return {
      ...t,
      descricao: apelido.descricao,
      _descricaoOriginal: t.descricao,
      _apelido: { descricao: apelido.descricao, categoria: apelido.categoria || null },
      ...(usaCategoria ? { categoria: apelido.categoria, _catTocada: true } : {}),
    }
  })
}

// O que gravar depois de importar: linhas renomeadas viram (ou atualizam) apelidos; linha
// que tinha um apelido aplicado e voltou ao texto do extrato apaga o apelido. Apelido
// aplicado e mantido igual (nome e categoria) não é regravado. A categoria só entra quando
// a pessoa a escolheu (ou veio do próprio apelido) — palpite automático não.
export function mudancasDeApelidos(transacoes, resolveCategoria = t => t.categoria) {
  const salvar = []
  const remover = []
  for (const t of transacoes) {
    const original = t._descricaoOriginal
    if (original === undefined) continue
    const chave = chaveApelido(original)
    if (!chave) continue

    const nome = (t.descricao || '').trim()
    if (nome && nome !== original.trim()) {
      const categoria = t._catTocada ? resolveCategoria(t) : null
      const igualAoLembrado = t._apelido && t._apelido.descricao === nome && t._apelido.categoria === categoria
      // textoExtrato: o texto como veio no extrato, só pra lista de nomes lembrados no perfil.
      if (!igualAoLembrado) salvar.push({ chave, descricao: nome, categoria, textoExtrato: original.trim().slice(0, 300) })
    } else if (t._apelido) {
      remover.push(chave)
    }
  }
  return { salvar, remover }
}
