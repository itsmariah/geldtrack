import { createContext, useContext, useState, useEffect } from 'react'
import api, { usaTokenLocal, guardarToken, esquecerToken } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Na web a sessão está num cookie que o JavaScript não lê: o "user" salvo é só pra
    // abrir a tela sem esperar o servidor. Se o cookie tiver expirado, a primeira chamada
    // à API volta 401 e o interceptor (services/api.js) manda pro login.
    const savedUser = localStorage.getItem('user')
    const token = localStorage.getItem('token')
    if (savedUser && (token || !usaTokenLocal)) {
      setUser(JSON.parse(savedUser))
    }
    // Quem vem da versão antiga do app tem o token no localStorage: troca por um cookie
    // e apaga o token. Se falhar por rede, tenta de novo na próxima vez que abrir.
    if (token && !usaTokenLocal) {
      api.post('/auth/sessao').then(esquecerToken, () => {})
    }
    setLoading(false)
  }, [])

  const entrar = data => {
    guardarToken(data.token) // só no Electron; na web o servidor já gravou o cookie
    localStorage.setItem('user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }

  const login = async (email, senha) => {
    const { data } = await api.post('/auth/login', { email, senha })
    return entrar(data)
  }

  const register = async (nome, email, senha) => {
    const { data } = await api.post('/auth/register', { nome, email, senha })
    return entrar(data)
  }

  // Apaga o cookie no servidor (o JavaScript não consegue) e limpa o que ficou aqui. Não
  // espera a resposta: sair tem que funcionar mesmo sem internet.
  const logout = () => {
    api.post('/auth/logout').catch(() => {})
    esquecerToken()
    localStorage.removeItem('user')
    setUser(null)
  }

  // Recarrega os dados do usuário logado (inclusive a família) sem precisar de um novo
  // login — usado depois de ações que mudam a família ativa (entrar, sair, ser removido)
  // mas que não passam por /auth/profile.
  const refreshUser = async () => {
    const { data } = await api.get('/auth/me')
    localStorage.setItem('user', JSON.stringify(data))
    setUser(data)
    return data
  }

  const updateProfile = async (payload) => {
    const { data } = await api.put('/auth/profile', payload)
    // Trocar a senha invalida o token anterior no backend. Na web o servidor já troca o
    // cookie; no Electron a resposta traz o token novo, que substitui o salvo.
    const { token, ...userFields } = data
    guardarToken(token)
    const updated = { ...user, ...userFields }
    localStorage.setItem('user', JSON.stringify(updated))
    setUser(updated)
    return updated
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateProfile, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
