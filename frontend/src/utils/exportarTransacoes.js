import api from '../services/api'

// Baixa o CSV de transações, com os filtros recebidos (sem filtro = todas).
export async function exportarTransacoesCsv(params) {
  const res = await api.get('/transactions/export', { params, responseType: 'blob' })
  const url = URL.createObjectURL(res.data)
  const now = new Date()
  const dataArquivo = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const link = document.createElement('a')
  link.href = url
  link.download = `geldtrack-transacoes-${dataArquivo}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
