import { useEffect, useMemo, useState } from 'react'
import api from '../services/api'
import { useToast } from '../context/ToastContext'
import { useCategorias } from '../context/CategoriasContext'
import Modal from './Modal'
import Alert from './Alert'
import { Loader2, Search, Trash2, X } from 'lucide-react'

// Lista dos "nomes lembrados" da importação de extrato (ver utils/apelidos.js): dá pra
// renomear, trocar a categoria ou esquecer cada um. Editar é um PUT /apelidos com a mesma
// chave; esquecer usa o "Desfazer" do toast — só apaga no servidor quando o toast some.

const semAcento = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function LinhaNome({ apelido, categorias, onSalvar, onEsquecer }) {
  const [nome, setNome] = useState(apelido.descricao)
  useEffect(() => setNome(apelido.descricao), [apelido.descricao])

  const salvarNome = () => {
    const limpo = nome.trim()
    if (!limpo) return setNome(apelido.descricao)
    if (limpo !== apelido.descricao) onSalvar({ ...apelido, descricao: limpo })
  }

  // Categoria lembrada que foi excluída depois: continua na lista (a importação a ignora),
  // marcada, pra pessoa poder trocar.
  const categoriaSumiu = apelido.categoria && !categorias.includes(apelido.categoria)
  const idNome = `nome-lembrado-${apelido.chave.replace(/ /g, '-')}`

  return (
    <li className="nomes-lembrados-item">
      <div className="nomes-lembrados-campos">
        <label className="sr-only" htmlFor={idNome}>Nome para “{apelido.textoExtrato || apelido.chave}”</label>
        <input
          id={idNome}
          className="nomes-lembrados-nome"
          value={nome}
          maxLength={200}
          onChange={e => setNome(e.target.value)}
          onBlur={salvarNome}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.stopPropagation() // não fecha o modal: só desfaz a edição
              setNome(apelido.descricao)
            }
          }}
        />
        <select
          className="filter-select nomes-lembrados-categoria"
          value={apelido.categoria || ''}
          onChange={e => onSalvar({ ...apelido, categoria: e.target.value || null })}
          aria-label={`Categoria de ${apelido.descricao}`}
        >
          <option value="">Sem categoria</option>
          {categoriaSumiu && <option value={apelido.categoria}>{apelido.categoria} (excluída)</option>}
          {categorias.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <button
          type="button"
          className="btn-icon btn-danger"
          onClick={() => onEsquecer(apelido)}
          aria-label={`Esquecer ${apelido.descricao}`}
          title="Esquecer este nome"
        >
          <Trash2 size={16} />
        </button>
      </div>
      <span className="nomes-lembrados-origem">no extrato: {apelido.textoExtrato || apelido.chave}</span>
    </li>
  )
}

export default function NomesLembradosModal({ onClose }) {
  const toast = useToast()
  const { todasCategorias } = useCategorias()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  useEffect(() => {
    let ativo = true
    api.get('/apelidos')
      .then(res => { if (ativo) setLista(res.data) })
      .catch(err => { if (ativo) setErro(err.response?.data?.error || 'Não foi possível carregar os nomes lembrados.') })
    return () => { ativo = false }
  }, [])

  const exibidos = useMemo(() => {
    const termo = semAcento(busca.trim())
    if (!lista || !termo) return lista || []
    return lista.filter(a => [a.descricao, a.textoExtrato, a.chave, a.categoria].some(v => semAcento(v).includes(termo)))
  }, [lista, busca])

  const substituir = novo => setLista(l => l.map(a => (a.chave === novo.chave ? novo : a)))

  // Otimista: a lista muda na hora e volta ao que era se o servidor recusar.
  const salvar = async novo => {
    const antigo = lista.find(a => a.chave === novo.chave)
    substituir(novo)
    try {
      await api.put('/apelidos', { salvar: [{ chave: novo.chave, descricao: novo.descricao, categoria: novo.categoria }] })
    } catch (err) {
      if (antigo) substituir(antigo)
      toast.error(err.response?.data?.error || 'Não foi possível salvar a alteração.')
    }
  }

  const esquecer = apelido => {
    const posicao = lista.findIndex(a => a.chave === apelido.chave)
    const voltar = () => setLista(l => {
      if (l.some(a => a.chave === apelido.chave)) return l
      const copia = [...l]
      copia.splice(Math.min(posicao, copia.length), 0, apelido)
      return copia
    })
    setLista(l => l.filter(a => a.chave !== apelido.chave))
    toast.undoable(`“${apelido.descricao}” esquecido.`, {
      onUndo: voltar,
      onCommit: () => api.put('/apelidos', { remover: [apelido.chave] }).catch(() => {
        voltar()
        toast.error('Não foi possível esquecer o nome. Tente de novo.')
      }),
    })
  }

  const total = lista?.length || 0

  return (
    <Modal onClose={onClose}>
      <div className="modal-header">
        <h3>Nomes lembrados</h3>
        <button className="modal-close" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
      </div>

      <p className="form-hint nomes-lembrados-intro">
        Quando você troca o nome de uma transação na importação de extrato, o app aplica o mesmo nome (e a categoria escolhida) nas próximas importações.
      </p>

      {erro && <Alert type="error">{erro}</Alert>}

      {!lista && !erro && (
        <div className="limpar-dados-carregando"><Loader2 size={16} className="icon-spin" aria-hidden="true" /> Carregando...</div>
      )}

      {lista && total === 0 && (
        <div className="empty-state">
          <p>Nenhum nome lembrado ainda</p>
          <p className="empty-state-sub">Na prévia da importação de extrato, clique na descrição de uma transação para trocar o nome. Ele aparece aqui depois de importar.</p>
        </div>
      )}

      {lista && total > 0 && (
        <>
          {total > 5 && (
            <div className="ofx-busca nomes-lembrados-busca">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Buscar nome ou texto do extrato..."
                aria-label="Buscar nome lembrado"
              />
            </div>
          )}
          <p className="nomes-lembrados-contagem" aria-live="polite">
            {busca.trim()
              ? `${exibidos.length} de ${total}`
              : `${total} ${total === 1 ? 'nome' : 'nomes'}`}
          </p>
          {exibidos.length === 0
            ? <p className="nomes-lembrados-vazio">Nenhum nome encontrado para “{busca.trim()}”.</p>
            : (
              <ul className="nomes-lembrados-lista">
                {exibidos.map(a => (
                  <LinhaNome key={a.chave} apelido={a} categorias={todasCategorias} onSalvar={salvar} onEsquecer={esquecer} />
                ))}
              </ul>
            )}
        </>
      )}

      <div className="modal-footer">
        <button type="button" className="btn btn-primary" onClick={onClose}>Fechar</button>
      </div>
    </Modal>
  )
}
