import axios from 'axios'

// Login fica num cookie httpOnly que o servidor grava (ver backend/utils/sessao.js): o
// JavaScript da página não enxerga o token, então um script malicioso não tem como roubá-lo.
// Pra isso a API precisa estar no mesmo site da página — em produção, o /api da Vercel
// repassa pro Render (vercel.json); em desenvolvimento, o proxy do Vite faz o mesmo.
//
// Exceção: o app desktop (Electron) carrega a página via file://, onde cookie não
// funciona — lá o token continua guardado no localStorage e vai no cabeçalho Authorization.
export const usaTokenLocal = window.location.protocol === 'file:'

const baseURL = usaTokenLocal ? 'http://localhost:3001/api' : '/api'

const api = axios.create({ baseURL })

// Prova pro backend que a requisição veio do próprio app: sem esse cabeçalho, alterações
// autenticadas por cookie são recusadas (proteção contra CSRF).
api.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest'

export function guardarToken(token) {
  if (!usaTokenLocal || !token) return
  localStorage.setItem('token', token)
  api.defaults.headers.common['Authorization'] = `Bearer ${token}`
}

export function esquecerToken() {
  localStorage.removeItem('token')
  delete api.defaults.headers.common['Authorization']
}

// Token salvo: no Electron, é o normal; na web, sobrou da versão antiga do app (antes do
// cookie) e é trocado por um cookie em AuthContext (POST /auth/sessao).
const tokenSalvo = localStorage.getItem('token')
if (tokenSalvo) {
  api.defaults.headers.common['Authorization'] = `Bearer ${tokenSalvo}`
}

// Rotas onde um 401 significa "credenciais inválidas" (não "sessão expirada") —
// o formulário da própria página já mostra o erro, então o interceptor não deve
// forçar um redirecionamento/reload por cima dessa mensagem.
const AUTH_ROUTES_WITHOUT_SESSION = ['/auth/login', '/auth/register']

api.interceptors.response.use(
  res => res,
  err => {
    const isAuthRoute = AUTH_ROUTES_WITHOUT_SESSION.some(path => err.config?.url?.includes(path))
    if (err.response?.status === 401 && !isAuthRoute) {
      esquecerToken()
      localStorage.removeItem('user')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default api
