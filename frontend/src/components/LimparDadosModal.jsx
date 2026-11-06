import { useEffect, useState } from 'react'
import api from '../services/api'
import { useToast } from '../context/ToastContext'
import { exportarTransacoesCsv } from '../utils/exportarTransacoes'
import Modal from './Modal'
import Alert from './Alert'
import PasswordInput from './PasswordInput'
import { Download, Loader2, X } from 'lucide-react'

// Avisa a página aberta (ver AppLayout) que os dados dela não existem mais.
export const DADOS_LIMPOS = 'geldtrack:dados-limpos'

const OPCOES = [
  { id: 'transacoes', nome: 'Transações e transferências', total: r => r.transacoes + r.transferencias },
  { id: 'recorrencias', nome: 'Recorrências', total: r => r.recorrencias },
  { id: 'metas', nome: 'Metas', total: r => r.metas },
  { id: 'orcamentos', nome: 'Orçamentos', total: r => r.orcamentos },
  { id: 'eventos', nome: 'Eventos', total: r => r.eventos },
  { id: 'contas', nome: 'Contas', total: r => r.contas },
]
const TODOS = OPCOES.map(o => o.id)

// Apagar as contas leva junto o que depende delas, então essas opções ficam marcadas e travadas.
const PRESOS_AS_CONTAS = ['transacoes', 'recorrencias']

function avisos(marcados, resumo) {
  const lista = []
  const tem = id => marcados.includes(id)

  if (resumo.membros > 1) {
    lista.push('Vale para a família inteira, inclusive o que os outros membros lançaram.')
  }
  if (tem('contas')) {
    lista.push('Todas as contas são apagadas, e a família recomeça com uma "Conta principal" zerada.')
    if (resumo.conexoes > 0) lista.push('As conexões com bancos são desfeitas.')
  } else if (tem('transacoes')) {
    lista.push('O saldo de cada conta volta ao saldo inicial.')
    if (resumo.conexoes > 0) lista.push('Nas contas conectadas a bancos, o saldo deixa de bater com o do banco.')
  }
  if (tem('transacoes') && !tem('recorrencias') && resumo.recorrencias > 0) {
    lista.push('As recorrências continuam, mas só geram lançamentos a partir de amanhã. As que já terminaram ficam pausadas.')
  }
  if (tem('recorrencias') && !tem('transacoes')) {
    lista.push('As transações já geradas pelas recorrências continuam no dashboard.')
  }
  if (tem('eventos') && !tem('transacoes')) {
    lista.push('As transações dos eventos continuam no dashboard, sem a etiqueta do evento.')
  }
  lista.push('Grupos, categorias e membros da família não mudam.')
  return lista
}

// Apaga em massa o que o dono escolher. As regras estão em backend/utils/limparDados.js — o
// texto acima precisa acompanhar se elas mudarem.
export default function LimparDadosModal({ onClose, onConcluido }) {
  const toast = useToast()
  const [resumo, setResumo] = useState(null)
  const [selecionados, setSelecionados] = useState([])
  const [senha, setSenha] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [exportando, setExportando] = useState(false)

  useEffect(() => {
    let ativo = true
    api.get('/familia/limpar-dados/resumo')
      .then(res => { if (ativo) setResumo(res.data) })
      .catch(err => { if (ativo) setError(err.response?.data?.error || 'Não foi possível carregar seus dados. Tente novamente.') })
    return () => { ativo = false }
  }, [])

  const contasMarcadas = selecionados.includes('contas')
  const marcados = contasMarcadas ? [...new Set([...selecionados, ...PRESOS_AS_CONTAS])] : selecionados
  const tudoMarcado = TODOS.every(id => marcados.includes(id))

  const alternar = (id, marcar) => {
    setSelecionados(atual => (marcar ? [...atual, id] : atual.filter(item => item !== id)))
  }

  const handleExportar = async () => {
    setExportando(true)
    setError('')
    try {
      await exportarTransacoesCsv()
    } catch (err) {
      console.error(err)
      setError('Não foi possível exportar as transações. Tente novamente.')
    } finally {
      setExportando(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/familia/limpar-dados', { senha, itens: marcados })
      window.dispatchEvent(new Event(DADOS_LIMPOS))
      toast('Dados limpos.')
      onConcluido()
    } catch (err) {
      setError(err.response?.data?.error || 'Não foi possível limpar os dados. Tente novamente.')
      setLoading(false)
    }
  }

  return (
    <Modal onClose={onClose}>
      <div className="modal-header">
        <h3>Limpar dados</h3>
        <button className="modal-close" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {!resumo && !error && (
        <p className="limpar-dados-carregando">
          <Loader2 size={16} className="icon-spin" aria-hidden="true" /> Carregando seus dados...
        </p>
      )}

      {resumo && (
        <form onSubmit={handleSubmit}>
          <fieldset className="form-group limpar-dados-opcoes">
            <legend className="form-legend">O que você quer apagar?</legend>
            <label className="checkbox-row limpar-dados-tudo">
              <input
                type="checkbox"
                checked={tudoMarcado}
                onChange={e => setSelecionados(e.target.checked ? TODOS : [])}
              />
              Tudo
            </label>
            {OPCOES.map(opcao => (
              <label key={opcao.id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={marcados.includes(opcao.id)}
                  disabled={contasMarcadas && PRESOS_AS_CONTAS.includes(opcao.id)}
                  onChange={e => alternar(opcao.id, e.target.checked)}
                />
                <span className="limpar-dados-nome">{opcao.nome}</span>
                <span className="limpar-dados-total">{opcao.total(resumo)}</span>
              </label>
            ))}
          </fieldset>

          {marcados.length > 0 && (
            <>
              <ul className="excluir-conta-lista">
                {avisos(marcados, resumo).map(aviso => <li key={aviso}>{aviso}</li>)}
              </ul>

              {marcados.includes('transacoes') && resumo.transacoes > 0 && (
                <button type="button" className="btn btn-outline btn-sm limpar-dados-exportar" onClick={handleExportar} disabled={exportando}>
                  {exportando ? <Loader2 size={16} className="icon-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
                  {exportando ? 'Exportando...' : 'Exportar transações em CSV antes'}
                </button>
              )}

              <p className="excluir-conta-aviso">Essa ação não pode ser desfeita.</p>

              <div className="form-group">
                <label htmlFor="limpar-dados-senha">Digite sua senha para confirmar</label>
                <PasswordInput
                  id="limpar-dados-senha"
                  value={senha}
                  onChange={e => setSenha(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
            </>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn-danger" disabled={loading || !senha || marcados.length === 0}>
              {loading && <Loader2 size={16} className="icon-spin" aria-hidden="true" />}
              {loading ? 'Limpando...' : 'Limpar dados'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
