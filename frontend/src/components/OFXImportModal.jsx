import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { readOFXFile, parseOFX } from '../utils/ofxParser'
import { guessCategory } from '../utils/categoriaInteligente'
import { aplicarApelidos, mudancasDeApelidos } from '../utils/apelidos'
import { fmt } from '../utils/format'
import api from '../services/api'
import { useCategorias } from '../context/CategoriasContext'
import Modal from './Modal'
import Alert from './Alert'
import PasswordInput from './PasswordInput'
import { Loader2, X, FileUp, CheckCircle2, Search, Pencil, AlertTriangle, Lock } from 'lucide-react'

const RE_OFX = /\.(ofx|ofc)$/i
const RE_PDF = /\.pdf$/i

const ETAPAS = [
  { id: 'upload', label: 'Arquivo' },
  { id: 'preview', label: 'Revisar' },
  { id: 'done', label: 'Pronto' },
]

const FILTROS = [
  { id: 'todas', label: 'Todas' },
  { id: 'marcadas', label: 'Marcadas' },
  { id: 'existentes', label: 'Já existem' },
  { id: 'receita', label: 'Receitas' },
  { id: 'despesa', label: 'Despesas' },
]

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const dataBR = (iso) => iso.split('-').reverse().join('/')
const semAcento = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const mesPorExtenso = (anoMes) => {
  const texto = new Date(`${anoMes}-01T00:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function passaNoFiltro(t, filtro) {
  if (filtro === 'marcadas') return t.selected
  if (filtro === 'existentes') return Boolean(t._duplicada)
  if (filtro === 'receita' || filtro === 'despesa') return t.tipo === filtro
  return true
}

// Importa extrato em OFX (formato padrão, leitura exata) ou PDF (cada banco tem o seu
// layout — leitura por heurística, ver utils/extratoTexto.js). Os dois são lidos no
// navegador: o arquivo não é enviado pro servidor, só as transações que a pessoa confirmar.
export default function OFXImportModal({ contas, onClose, onImported }) {
  const navigate = useNavigate()
  const { todasCategorias } = useCategorias()
  const [step, setStep]               = useState('upload') // upload | preview | done
  const [transactions, setTransactions] = useState([])
  const [contaId, setContaId]         = useState(contas?.[0]?.id || '')
  const [error, setError]             = useState('')
  const [importing, setImporting]     = useState(false)
  const [importedCount, setImportedCount] = useState(0)
  const [importedMonth, setImportedMonth] = useState(null)
  const [dragging, setDragging]       = useState(false)
  const [lendo, setLendo]             = useState(false)
  const [origem, setOrigem]           = useState(null) // 'ofx' | 'pdf'
  const [nomeArquivo, setNomeArquivo] = useState('')
  // PDF é lido por heurística: só libera a importação depois que a pessoa confirma que conferiu.
  const [conferido, setConferido]     = useState(false)
  const precisaConferir = origem === 'pdf'
  const [pdfProtegido, setPdfProtegido] = useState(null) // arquivo aguardando a senha
  const [senhaPdf, setSenhaPdf]       = useState('')
  const [filtro, setFiltro]           = useState('todas')
  const [busca, setBusca]             = useState('')
  const inputRef = useRef(null)
  const headerCheckboxRef = useRef(null)
  const [verificando, setVerificando] = useState(false)
  const verificacaoRef = useRef(0) // descarta respostas de verificações antigas (trocou de conta no meio)
  const apelidosRef = useRef(null) // nomes lembrados, buscados uma vez por abertura do modal
  const [nomesSalvos, setNomesSalvos] = useState(0)

  // Sem os nomes lembrados a importação funciona igual — só não renomeia nada sozinha.
  const carregarApelidos = async () => {
    if (!apelidosRef.current) {
      apelidosRef.current = api.get('/apelidos').then(({ data }) => data).catch(() => [])
    }
    return apelidosRef.current
  }

  // Depois de importar, qualquer jeito de fechar (X, Esc, clicar fora) atualiza o Dashboard —
  // antes só o botão "Ver no Dashboard" fazia isso, e fechar pelo X deixava a tela desatualizada.
  const fechar = useCallback(() => {
    if (step === 'done') onImported()
    onClose()
  }, [step, onImported, onClose])

  // Marca as linhas que já existem na conta escolhida (mesmo tipo e valor, data com até 1
  // dia de diferença — ver backend/utils/marcarDuplicadas.js) e desmarca essas linhas. Refaz
  // ao trocar a conta ou o tipo de alguma linha. Linha que a pessoa marcou/desmarcou à mão
  // (_tocada) não muda de seleção sozinha; só ganha ou perde o aviso "Já existe".
  const assinaturaTipos = transactions.map(t => t.tipo).join(',')
  useEffect(() => {
    if (step !== 'preview' || !contaId || transactions.length === 0) return
    const id = ++verificacaoRef.current
    const chaves = transactions.map(t => t._key)
    setVerificando(true)
    api.post('/transactions/bulk/verificar', {
      contaId,
      transactions: transactions.map(t => ({ data: t.data, tipo: t.tipo, valor: t.valor })),
    })
      .then(({ data }) => {
        if (id !== verificacaoRef.current) return
        const porChave = new Map(data.duplicadas.map(d => [chaves[d.indice], { descricao: d.descricaoExistente, data: d.dataExistente }]))
        setTransactions(p => p.map(t => {
          const duplicada = porChave.has(t._key)
          const eraDuplicada = Boolean(t._duplicada)
          const selected = t._tocada ? t.selected
            : duplicada ? false
            : eraDuplicada ? true
            : t.selected
          return { ...t, selected, _duplicada: duplicada ? porChave.get(t._key) : null }
        }))
      })
      // Sem a verificação a importação continua possível — só não marca nada.
      .catch(() => {})
      .finally(() => { if (id === verificacaoRef.current) setVerificando(false) })
    // Dependências de propósito sem "transactions": a própria resposta reescreve a lista
    // (seleção/aviso), e isso não pode disparar outra verificação.
  }, [step, contaId, transactions.length, assinaturaTipos])

  const processFile = async (file, senha) => {
    setError('')
    try {
      let txs
      if (RE_OFX.test(file.name)) {
        txs = parseOFX(await readOFXFile(file))
        setOrigem('ofx')
      } else if (RE_PDF.test(file.name)) {
        setLendo(true)
        // import dinâmico: o leitor de PDF só é baixado quando alguém importa um PDF
        const { parseExtratoPdf } = await import('../utils/extratoPdf')
        txs = await parseExtratoPdf(file, senha)
        setOrigem('pdf')
      } else {
        throw new Error('Arquivo inválido. Selecione um extrato .ofx ou .pdf exportado pelo seu banco.')
      }
      txs = aplicarApelidos(txs, await carregarApelidos(), todasCategorias)
      setNomeArquivo(file.name)
      setPdfProtegido(null)
      setSenhaPdf('')
      setConferido(false)
      setFiltro('todas')
      setBusca('')
      setTransactions(txs)
      setStep('preview')
    } catch (err) {
      if (err?.name === 'SenhaPdfError') {
        setPdfProtegido(file)
        if (err.senhaIncorreta) setError('Senha incorreta. Tente de novo.')
        return
      }
      setError(err.message || 'Erro ao processar o arquivo.')
    } finally {
      setLendo(false)
    }
  }

  const handleFileInput = (e) => {
    const f = e.target.files?.[0]
    e.target.value = '' // permite escolher o mesmo arquivo de novo depois de "Trocar arquivo"
    if (f) processFile(f)
  }

  // Sem useCallback: com dependências vazias, o drop usava o processFile da primeira
  // renderização (com a lista de categorias de quando o modal abriu, às vezes ainda vazia).
  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files?.[0]
    if (f) processFile(f)
  }

  const voltarParaArquivo = () => {
    setStep('upload')
    setTransactions([])
    setError('')
  }

  const atualizar     = (key, fn)        => setTransactions(p => p.map(t => t._key === key ? fn(t) : t))
  const toggle        = (key)            => atualizar(key, t => ({ ...t, selected: !t.selected, _tocada: true }))
  const setcat        = (key, categoria) => atualizar(key, t => ({ ...t, categoria, _catTocada: true }))
  const setCustomCat  = (key, value)     => atualizar(key, t => ({ ...t, customCategoria: value }))
  const toggleTipo    = (key)            => atualizar(key, t => ({ ...t, tipo: t.tipo === 'receita' ? 'despesa' : 'receita' }))
  // Volta ao texto do extrato. Numa linha com nome lembrado, isso faz o app esquecer o nome
  // ao importar (ver mudancasDeApelidos).
  const usarOriginal  = (key)            => atualizar(key, t => ({ ...t, descricao: t._descricaoOriginal }))
  // Renomear (ex: nome fantasia "Renilde Barros E Silva" → "Diarista"). Guarda o texto do
  // extrato pra mostrar como referência. Se a pessoa ainda não escolheu a categoria à mão,
  // tenta sugerir de novo pelo nome novo — mas só troca se achar algo melhor que "Outros".
  const setDescricao  = (key, descricao) => atualizar(key, t => {
    const original = t._descricaoOriginal ?? t.descricao
    const sugestao = t._catTocada ? null : guessCategory(descricao, t.tipo)
    return { ...t, descricao, _descricaoOriginal: original, categoria: sugestao && sugestao !== 'Outros' ? sugestao : t.categoria }
  })

  // Linhas que aparecem na tabela agora (filtro + busca). Ações em massa valem só pra elas:
  // buscar "ifood", marcar todas e definir a categoria de uma vez.
  const termo = semAcento(busca.trim())
  const visiveis = useMemo(() => transactions.filter(t =>
    passaNoFiltro(t, filtro) &&
    (!termo || semAcento(t.descricao).includes(termo) || semAcento(t._descricaoOriginal).includes(termo))
  ), [transactions, filtro, termo])
  const chavesVisiveis = useMemo(() => new Set(visiveis.map(t => t._key)), [visiveis])

  const visiveisMarcadas = visiveis.filter(t => t.selected).length
  const todasVisiveisMarcadas = visiveis.length > 0 && visiveisMarcadas === visiveis.length
  const algumasVisiveisMarcadas = visiveisMarcadas > 0 && !todasVisiveisMarcadas

  useEffect(() => {
    if (headerCheckboxRef.current) headerCheckboxRef.current.indeterminate = algumasVisiveisMarcadas
  }, [algumasVisiveisMarcadas])

  const marcarVisiveis = (valor) => setTransactions(p => p.map(t => chavesVisiveis.has(t._key) ? { ...t, selected: valor, _tocada: true } : t))
  const categoriaEmLote = (categoria) => {
    if (!categoria) return
    setTransactions(p => p.map(t => chavesVisiveis.has(t._key) && t.selected ? { ...t, categoria, _catTocada: true } : t))
  }

  const resolveCategoria = (t) =>
    t.categoria === 'Outros' && t.customCategoria?.trim() ? t.customCategoria.trim() : t.categoria

  const textoDuplicada = (t) => {
    const { descricao, data } = t._duplicada
    const outroDia = data && data !== t.data ? ` em ${dataBR(data)}` : ''
    return `Já existe nesta conta uma transação de mesmo tipo e valor${outroDia}${descricao ? `: "${descricao}"` : ''}. Marque a linha se for outra transação.`
  }

  const handleImport = async () => {
    const toImport = transactions.filter(t => t.selected)
    if (!toImport.length) { setError('Selecione ao menos uma transação.'); return }
    if (precisaConferir && !conferido) { setError('Confirme que conferiu as transações antes de importar.'); return }
    setImporting(true)
    setError('')
    try {
      const { data } = await api.post('/transactions/bulk', {
        contaId,
        transactions: toImport.map(t => ({
          tipo: t.tipo, valor: t.valor, categoria: resolveCategoria(t), descricao: t.descricao, data: t.data,
        })),
      })
      setImportedCount(data.count)
      // mês com mais transações importadas — é pra ele que "Ver em Relatórios" leva
      const monthCounts = {}
      for (const t of toImport) {
        const m = t.data.slice(0, 7)
        monthCounts[m] = (monthCounts[m] || 0) + 1
      }
      const topMonth = Object.entries(monthCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null
      setImportedMonth(topMonth)

      // Grava os nomes trocados pra próxima importação. Falhar aqui não desfaz nada — as
      // transações já foram importadas; só não ficam lembrados.
      const mudancas = mudancasDeApelidos(transactions, resolveCategoria)
      if (mudancas.salvar.length || mudancas.remover.length) {
        try {
          await api.put('/apelidos', mudancas)
          setNomesSalvos(mudancas.salvar.length)
          apelidosRef.current = null
        } catch { /* segue sem lembrar */ }
      }
      setStep('done')
    } catch (err) {
      setError(err.response?.data?.error || 'Erro ao importar transações.')
    } finally {
      setImporting(false)
    }
  }

  const selected = transactions.filter(t => t.selected)
  const qtdDuplicadas = transactions.filter(t => t._duplicada).length
  const qtdLembrados = transactions.filter(t => t._apelido && t.descricao !== t._descricaoOriginal).length
  const totalReceitas = selected.filter(t => t.tipo === 'receita').reduce((s, t) => s + t.valor, 0)
  const totalDespesas = selected.filter(t => t.tipo === 'despesa').reduce((s, t) => s + t.valor, 0)
  const resultado = totalReceitas - totalDespesas
  const contarFiltro = (id) => id === 'todas' ? transactions.length : transactions.filter(t => passaNoFiltro(t, id)).length
  const nomeConta = contas?.find(c => c.id === Number(contaId))?.nome
  const etapaAtual = ETAPAS.findIndex(e => e.id === step)

  return (
    <Modal onClose={fechar} wide>
      <div className="modal-header">
        <div className="ofx-titulo">
          <h3>Importar extrato</h3>
          <ol className="ofx-etapas" aria-label="Etapas da importação">
            {ETAPAS.map((e, i) => (
              <li
                key={e.id}
                className={`ofx-etapa${i === etapaAtual ? ' ofx-etapa--atual' : ''}${i < etapaAtual ? ' ofx-etapa--feita' : ''}`}
                aria-current={i === etapaAtual ? 'step' : undefined}
              >
                <span className="ofx-etapa-num" aria-hidden="true">{i < etapaAtual ? '✓' : i + 1}</span>
                {e.label}
              </li>
            ))}
          </ol>
        </div>
        <button className="modal-close" onClick={fechar} aria-label="Fechar"><X size={20} /></button>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {/* ── ETAPA 1: arquivo ── */}
      {step === 'upload' && pdfProtegido && (
        <form onSubmit={(e) => { e.preventDefault(); processFile(pdfProtegido, senhaPdf) }}>
          <div className="ofx-senha-box">
            <Lock size={20} aria-hidden="true" />
            <p>
              <strong>{pdfProtegido.name}</strong> é protegido por senha. Muitos bancos usam o CPF (só números) ou parte dele.
            </p>
          </div>
          <div className="form-group">
            <label htmlFor="pdf-senha">Senha do PDF</label>
            <PasswordInput id="pdf-senha" value={senhaPdf} onChange={e => setSenhaPdf(e.target.value)} autoComplete="off" autoFocus required />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={() => { setPdfProtegido(null); setSenhaPdf(''); setError('') }}>Escolher outro arquivo</button>
            <button type="submit" className="btn btn-primary" disabled={lendo || !senhaPdf}>
              {lendo && <Loader2 size={16} className="icon-spin" aria-hidden="true" />}
              Abrir PDF
            </button>
          </div>
        </form>
      )}

      {step === 'upload' && !pdfProtegido && (
        <>
          <div
            className={`ofx-dropzone${dragging ? ' ofx-dropzone--active' : ''}${lendo ? ' ofx-dropzone--lendo' : ''}`}
            role="button"
            tabIndex={lendo ? -1 : 0}
            aria-label="Selecionar arquivo de extrato (.ofx ou .pdf)"
            aria-busy={lendo}
            onClick={() => !lendo && inputRef.current?.click()}
            onKeyDown={(e) => { if (!lendo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            {lendo ? (
              <>
                <Loader2 size={36} className="icon-spin ofx-dropzone-icon" aria-hidden="true" />
                <p className="ofx-dropzone-title">Lendo o PDF...</p>
                <p className="ofx-dropzone-sub">Isso leva só alguns segundos.</p>
              </>
            ) : (
              <>
                <FileUp size={36} className="ofx-dropzone-icon" aria-hidden="true" />
                <p className="ofx-dropzone-title">{dragging ? 'Solte o arquivo aqui' : 'Arraste o extrato aqui'}</p>
                <p className="ofx-dropzone-sub">ou <span className="ofx-dropzone-link">escolha um arquivo</span> do seu aparelho</p>
              </>
            )}
            <input ref={inputRef} type="file" accept=".ofx,.ofc,.pdf,application/pdf" hidden onChange={handleFileInput} />
          </div>

          <div className="ofx-formatos">
            <div className="ofx-formato">
              <span className="ofx-formato-tag">OFX</span>
              <div>
                <strong>Leitura exata.</strong> Prefira quando o banco oferecer, geralmente em "Exportar extrato".
              </div>
            </div>
            <div className="ofx-formato">
              <span className="ofx-formato-tag ofx-formato-tag--pdf">PDF</span>
              <div>
                <strong>Leitura aproximada.</strong> Para bancos que só exportam PDF, como o Mercado Pago. Você confere tudo antes de importar.
              </div>
            </div>
          </div>
          <p className="ofx-hint">O arquivo é lido aqui no seu aparelho e não é enviado para o servidor. Só as transações que você confirmar são salvas.</p>
        </>
      )}

      {/* ── ETAPA 2: revisar ── */}
      {step === 'preview' && (
        <>
          <div className="ofx-toolbar">
            <div className="ofx-arquivo">
              <span className={`ofx-formato-tag${origem === 'pdf' ? ' ofx-formato-tag--pdf' : ''}`}>{origem?.toUpperCase()}</span>
              <span className="ofx-arquivo-nome" title={nomeArquivo}>{nomeArquivo}</span>
              <button type="button" className="ofx-link" onClick={voltarParaArquivo}>Trocar arquivo</button>
            </div>
            <div className="ofx-conta">
              <label htmlFor="ofx-conta">Importar para</label>
              <select id="ofx-conta" className="filter-select" value={contaId} onChange={e => setContaId(Number(e.target.value))}>
                {contas?.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </div>
          </div>

          {origem === 'pdf' && (
            // PDF não tem formato padrão entre bancos: a leitura é por heurística (ver
            // utils/extratoTexto.js) e pode errar — por isso o aviso é "warning", não "info".
            <details className="ofx-aviso-pdf">
              <summary>
                <AlertTriangle size={16} aria-hidden="true" />
                <span><strong>A leitura de PDF pode ter imprecisões.</strong> Confira cada linha antes de importar.</span>
                <span className="ofx-aviso-mais">Saiba mais</span>
              </summary>
              <p>
                Cada banco monta o extrato de um jeito, então algumas transações podem ter ficado de fora, vir com valor,
                data ou descrição incompletos, ou com entrada e saída trocadas. Clique no tipo para trocar entre receita e
                despesa e desmarque o que não for transação. Se o seu banco oferecer OFX, prefira esse formato.
              </p>
            </details>
          )}

          {qtdLembrados > 0 && (
            <div className="ofx-lembrado-aviso" role="status">
              {qtdLembrados === 1
                ? '1 descrição foi trocada pelo nome que você usou antes.'
                : `${qtdLembrados} descrições foram trocadas pelos nomes que você usou antes.`}
            </div>
          )}

          {!verificando && qtdDuplicadas > 0 && (
            <div className="ofx-dup-aviso" role="status">
              {qtdDuplicadas === 1
                ? '1 transação já existe nesta conta e foi desmarcada.'
                : `${qtdDuplicadas} transações já existem nesta conta e foram desmarcadas.`}
              <button type="button" className="ofx-link" onClick={() => setFiltro('existentes')}>Ver</button>
            </div>
          )}

          <div className="ofx-filtros">
            <div className="ofx-busca">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Buscar descrição..."
                aria-label="Buscar transação pela descrição"
              />
            </div>
            <div className="chip-row ofx-chips" role="group" aria-label="Filtrar transações">
              {FILTROS.filter(f => f.id !== 'existentes' || qtdDuplicadas > 0).map(f => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip${filtro === f.id ? ' chip--active' : ''}`}
                  aria-pressed={filtro === f.id}
                  onClick={() => setFiltro(f.id)}
                >
                  {f.label} <span className="ofx-chip-count">{contarFiltro(f.id)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ofx-lote">
            <label className="ofx-lote-check">
              <input
                ref={headerCheckboxRef}
                type="checkbox"
                checked={todasVisiveisMarcadas}
                onChange={() => marcarVisiveis(!todasVisiveisMarcadas)}
                disabled={visiveis.length === 0}
              />
              {filtro === 'todas' && !termo ? 'Marcar todas' : `Marcar as ${visiveis.length} exibidas`}
            </label>
            <span className="ofx-lote-status">
              {verificando ? (
                <><Loader2 size={13} className="icon-spin" aria-hidden="true" /> verificando duplicadas...</>
              ) : (filtro !== 'todas' || termo)
                ? `${visiveisMarcadas} de ${plural(visiveis.length, 'exibida', 'exibidas')} marcada${visiveisMarcadas === 1 ? '' : 's'}`
                : null}
            </span>
            <select
              className="filter-select ofx-lote-cat"
              value=""
              onChange={e => categoriaEmLote(e.target.value)}
              disabled={visiveisMarcadas === 0}
              aria-label="Definir a categoria das transações marcadas"
            >
              <option value="">Categoria das marcadas...</option>
              {todasCategorias.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="ofx-table-wrap">
            <table className="ofx-table">
              <thead>
                <tr>
                  <th><span className="sr-only">Importar</span></th>
                  <th>Tipo</th>
                  <th>Data</th>
                  <th title="Clique na descrição para renomear. O nome novo é lembrado nas próximas importações.">Descrição <Pencil size={11} aria-hidden="true" /></th>
                  <th>Categoria</th>
                  <th style={{ textAlign: 'right' }}>Valor</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map(t => {
                  const renomeada = t._descricaoOriginal !== undefined && t._descricaoOriginal !== t.descricao
                  return (
                    <tr key={t._key} className={`${t.selected ? '' : 'ofx-row--unselected'}${t._duplicada ? ' ofx-row--existente' : ''}`}>
                      <td className="ofx-col-check">
                        <input
                          type="checkbox"
                          checked={t.selected}
                          onChange={() => toggle(t._key)}
                          aria-label={`Importar transação de ${fmt(t.valor)} em ${dataBR(t.data)}${t.descricao ? ` — ${t.descricao}` : ''}${t._duplicada ? ' (já existe nesta conta)' : ''}`}
                        />
                      </td>
                      <td className="ofx-col-tipo">
                        <button
                          type="button"
                          className={`ofx-badge ofx-badge--${t.tipo}`}
                          onClick={() => toggleTipo(t._key)}
                          title="Clique para trocar entre receita e despesa"
                          aria-label={`${t.tipo === 'receita' ? 'Receita' : 'Despesa'} — trocar para ${t.tipo === 'receita' ? 'despesa' : 'receita'}`}
                        >
                          {t.tipo === 'receita' ? '↑ Receita' : '↓ Despesa'}
                        </button>
                      </td>
                      <td className="ofx-date ofx-col-data">{dataBR(t.data)}</td>
                      <td className="ofx-desc ofx-col-desc">
                        {t._duplicada && (
                          <span className="ofx-badge ofx-badge--existente" title={textoDuplicada(t)}>Já existe</span>
                        )}
                        <span className="ofx-desc-edit">
                          <input
                            type="text"
                            className="ofx-desc-input"
                            value={t.descricao}
                            onChange={e => setDescricao(t._key, e.target.value)}
                            placeholder="Sem descrição"
                            title={renomeada ? `No extrato: ${t._descricaoOriginal}` : t.descricao}
                            aria-label={`Descrição da transação de ${fmt(t.valor)} em ${dataBR(t.data)}`}
                          />
                          <Pencil size={12} className="ofx-desc-lapis" aria-hidden="true" />
                        </span>
                        {renomeada && (
                          <span className="ofx-desc-original" title={t._descricaoOriginal}>
                            {t._apelido && <span className="ofx-lembrado">nome lembrado · </span>}
                            no extrato: {t._descricaoOriginal}
                          </span>
                        )}
                        {renomeada && (
                          <button type="button" className="ofx-link ofx-desfazer" onClick={() => usarOriginal(t._key)}>
                            {t._apelido ? 'usar o do extrato' : 'desfazer'}
                          </button>
                        )}
                      </td>
                      <td className="ofx-col-cat">
                        <select
                          className="ofx-cat-select"
                          value={t.categoria}
                          onChange={e => setcat(t._key, e.target.value)}
                          aria-label={`Categoria da transação de ${fmt(t.valor)} em ${dataBR(t.data)}`}
                        >
                          {todasCategorias.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                        {/* Só quando a pessoa escolheu "Outros" — não quando foi só o palpite automático,
                            senão quase toda linha ganhava um campo extra. */}
                        {t.categoria === 'Outros' && (t._catTocada || t.customCategoria) && (
                          <input
                            type="text"
                            className="ofx-cat-custom"
                            value={t.customCategoria || ''}
                            onChange={e => setCustomCat(t._key, e.target.value)}
                            placeholder="Especifique (opcional)..."
                            aria-label="Nome da categoria"
                          />
                        )}
                      </td>
                      <td className={`ofx-amount ofx-amount--${t.tipo} ofx-col-valor`}>
                        {t.tipo === 'receita' ? '+' : '-'}<span className="money">{fmt(t.valor)}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {visiveis.length === 0 && (
              <p className="ofx-vazio">
                Nenhuma transação {termo ? `com "${busca.trim()}"` : 'neste filtro'}.{' '}
                <button type="button" className="ofx-link" onClick={() => { setFiltro('todas'); setBusca('') }}>Mostrar todas</button>
              </p>
            )}
          </div>

          <div className="ofx-resumo" aria-label="Resumo das transações marcadas">
            <div className="ofx-resumo-item">
              <span>Entradas</span>
              <strong className="positive money">{fmt(totalReceitas)}</strong>
            </div>
            <div className="ofx-resumo-item">
              <span>Saídas</span>
              <strong className="negative money">{fmt(totalDespesas)}</strong>
            </div>
            <div className="ofx-resumo-item">
              <span>Resultado</span>
              <strong className={`${resultado >= 0 ? 'positive' : 'negative'} money`}>{resultado < 0 ? '-' : ''}{fmt(Math.abs(resultado))}</strong>
            </div>
          </div>

          {precisaConferir && (
            <label className="checkbox-row ofx-conferido">
              <input type="checkbox" checked={conferido} onChange={e => setConferido(e.target.checked)} />
              Conferi as transações: datas, valores e se cada uma é receita ou despesa estão corretos.
            </label>
          )}

          <div className="modal-footer">
            <span className="ofx-footer-info">{selected.length} de {transactions.length} {selected.length === 1 ? 'marcada' : 'marcadas'}</span>
            <button className="btn btn-outline" onClick={fechar}>Cancelar</button>
            <button
              className="btn btn-primary"
              onClick={handleImport}
              disabled={importing || !selected.length || (precisaConferir && !conferido)}
              title={precisaConferir && !conferido ? 'Marque "Conferi as transações" para importar' : undefined}
            >
              {importing && <Loader2 size={16} className="icon-spin" aria-hidden="true" />}
              {importing ? 'Importando...' : `Importar ${plural(selected.length, 'transação', 'transações')}`}
            </button>
          </div>
        </>
      )}

      {/* ── ETAPA 3: pronto ── */}
      {step === 'done' && (
        <div className="ofx-done">
          <CheckCircle2 size={56} className="ofx-done-icon" aria-hidden="true" />
          <p className="ofx-done-title">
            {importedCount === 1 ? '1 transação importada' : `${importedCount} transações importadas`}
            {nomeConta ? <> para <strong>{nomeConta}</strong></> : null}
          </p>
          <p className="ofx-done-sub">
            {importedMonth && <>A maior parte é de <strong>{mesPorExtenso(importedMonth)}</strong>. </>}
            {transactions.length > selected.length && (
              <>{plural(transactions.length - selected.length, 'linha ficou', 'linhas ficaram')} de fora.</>
            )}
          </p>
          {nomesSalvos > 0 && (
            <p className="ofx-done-sub ofx-done-nomes">
              {nomesSalvos === 1
                ? 'O nome que você trocou será usado sozinho nas próximas importações.'
                : `Os ${nomesSalvos} nomes que você trocou serão usados sozinhos nas próximas importações.`}
            </p>
          )}
          <div className="modal-footer ofx-done-acoes">
            <button className="btn btn-outline" onClick={fechar}>
              Ver no Dashboard
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                fechar()
                navigate(`/reports${importedMonth ? `?month=${importedMonth}` : ''}`)
              }}
            >
              Ver em Relatórios
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
