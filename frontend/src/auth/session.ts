import type { TokenAcesso, UsuarioLeitura } from '../types/api'

const SESSION_KEY = 'cinedata.session'
export const SESSION_INVALIDATED_EVENT = 'cinedata:session-invalidated'

export interface Sessao {
  renovavel?: boolean
  token: string
  usuario: UsuarioLeitura
}

export function carregarSessao(): Sessao | null {
  if (typeof window === 'undefined') return null
  try {
    const sessao = JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? 'null') as Sessao | null
    if (!sessao?.token || !sessao.usuario?.id) return null
    return sessao
  } catch {
    return null
  }
}

export function salvarSessao(resposta: TokenAcesso): Sessao {
  const sessao = { token: resposta.access_token, usuario: resposta.usuario, renovavel: true }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(sessao))
  return sessao
}

export function encerrarSessao(): void {
  window.localStorage.removeItem(SESSION_KEY)
}

export function invalidarSessaoSeAtual(token: string | null): void {
  if (!token || obterTokenSessao() !== token) return
  encerrarSessao()
  window.dispatchEvent(new Event(SESSION_INVALIDATED_EVENT))
}

export function atualizarUsuarioSessao(usuario: UsuarioLeitura): Sessao | null {
  const sessao = carregarSessao()
  if (!sessao) return null
  const atualizada = { ...sessao, usuario }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(atualizada))
  return atualizada
}

export function obterTokenSessao(): string | null {
  return carregarSessao()?.token ?? null
}
