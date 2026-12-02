import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import App from './App'
import { json, movie } from './test/movie'
import type { FilmeDetalhe } from './types/api'

vi.mock('./components/Hero', () => ({ Hero: () => <div>Destaque editorial</div> }))

const storedAdmin = {
  id: 'admin',
  email: 'admin@example.com',
  nome: 'Admin',
  role: 'admin',
  created_at: '2026-09-25T12:00:00Z',
}

const emptyCatalog = { itens: [], meta: { pagina: 1, tamanho_pagina: 12, total_itens: 0, total_paginas: 0 } }
const invalidSession = { codigo: 'TOKEN_INVALIDO', mensagem: 'É necessário iniciar uma sessão válida para esta operação.' }

it('abre como visitante na primeira visita e oferece login manual', async () => {
  localStorage.removeItem('cinedata.session')
  const fetcher = vi.fn((url: string) => {
    if (new URL(url).pathname.endsWith('/filmes')) return json(emptyCatalog)
    throw new Error(`Requisição não esperada: ${url}`)
  })
  vi.stubGlobal('fetch', fetcher)
  render(<App />)
  await screen.findByText('Nenhuma história por aqui. Ainda.')
  expect(screen.queryByRole('button', { name: 'Abrir seu perfil' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^Entrar$/ }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(fetcher.mock.calls.every(([url]) => !url.includes('/auth/'))).toBe(true)
})

it('abre o Analytics de demonstração sem criar sessão ou chamar as rotas administrativas', async () => {
  localStorage.removeItem('cinedata.session')
  const fetcher = vi.fn((url: string) => {
    if (new URL(url).pathname.endsWith('/filmes')) return json(emptyCatalog)
    throw new Error(`Requisição não esperada: ${url}`)
  })
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: /^Entrar$/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Explorar como admin' }))

  expect(screen.getByText('Analytics do chatbot com dados de exemplo. Somente leitura.')).toBeInTheDocument()
  await userEvent.selectOptions(await screen.findByLabelText('Status da pergunta'), 'timeout')
  const [details] = await screen.findAllByRole('button', { name: 'Ver detalhes' })
  await userEvent.click(details)
  expect(await screen.findByRole('heading', { name: 'Diagnóstico e desfecho' })).toBeInTheDocument()
  expect(localStorage.getItem('cinedata.session')).toBeNull()
  expect(screen.queryByRole('button', { name: /Adicionar filme/ })).not.toBeInTheDocument()
  expect(fetcher.mock.calls.every(([url]) => !url.includes('/admin/') && !url.includes('/auth/'))).toBe(true)
  vi.unstubAllGlobals()
})

it('mantém o avatar oculto enquanto valida e descarta a sessão antiga se o servidor rejeitar o token', async () => {
  localStorage.setItem('cinedata.session', JSON.stringify({
    token: 'token-antigo',
    usuario: { ...storedAdmin, avatar_url: '/avatar.png' },
  }))
  let respond!: (response: Response) => void
  const validation = new Promise<Response>((resolve) => { respond = resolve })
  vi.stubGlobal('fetch', vi.fn((url: string) =>
    url.endsWith('/auth/sessao') ? validation : json(emptyCatalog)))
  render(<App />)
  expect(screen.queryByRole('button', { name: 'Abrir seu perfil' })).not.toBeInTheDocument()
  respond(await json(invalidSession, 401))
  await waitFor(() => expect(localStorage.getItem('cinedata.session')).toBeNull())
  expect(screen.getByRole('button', { name: /^Entrar$/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Analytics' })).not.toBeInTheDocument()
})

it('fecha o perfil e volta ao estado visitante quando o token perde validade depois de validado', async () => {
  localStorage.setItem('cinedata.session', JSON.stringify({ token: 'token-expirado-depois', usuario: storedAdmin }))
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.endsWith('/auth/sessao')) return json(storedAdmin)
    if (url.endsWith('/auth/perfil')) return json(invalidSession, 401)
    return json(emptyCatalog)
  }))
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Abrir seu perfil' }))
  expect(await screen.findByRole('button', { name: /^Entrar$/ })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(localStorage.getItem('cinedata.session')).toBeNull()
})

it('completa cadastro, edição, avaliação e exclusão atualizando todas as listas sem recarregar a página', async () => {
  let current: FilmeDetalhe | null = null
  const fetcher = vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (path.endsWith('/auth/sessao')) return json(storedAdmin)
    if (path.endsWith('/minha-avaliacao')) return json(null)
    if (init?.method === 'POST' && path.endsWith('/avaliacoes')) {
      const review = { ...body, id: 'r', criada_em: '2026-09-24T12:00:00Z' }
      current = {
        ...current!,
        avaliacoes: [review],
        nota_media: body.nota,
        quantidade_avaliacoes: 1,
      }
      return json(review, 201)
    }
    if (init?.method === 'POST') {
      current = {
        ...movie,
        ...body,
        generos: body.generos.map((nome: string, index: number) => ({ id: String(index), nome })),
      }
      return json(current, 201)
    }
    if (init?.method === 'PATCH') {
      current = { ...current!, ...body }
      return json(current)
    }
    if (init?.method === 'DELETE') {
      current = null
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (path.endsWith('/filmes'))
      return json({
        itens: current ? [current] : [],
        meta: {
          pagina: 1,
          tamanho_pagina: 12,
          total_itens: current ? 1 : 0,
          total_paginas: current ? 1 : 0,
        },
      })
    return json(current)
  })
  vi.stubGlobal('fetch', fetcher)
  window.localStorage.setItem(
    'cinedata.session',
    JSON.stringify({
      token: 'token-de-teste',
      usuario: {
        id: 'admin',
        email: 'admin@example.com',
        nome: 'Admin',
        role: 'admin',
        created_at: '2026-09-25T12:00:00Z',
      },
    }),
  )
  render(<App />)
  await screen.findByText('Nenhuma história por aqui. Ainda.')
  await userEvent.click(screen.getByRole('button', { name: /Adicionar filme/ }))
  fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'Nova história' } })
  fireEvent.change(screen.getByLabelText('Diretor *'), { target: { value: 'Cineasta' } })
  fireEvent.change(screen.getByLabelText('Gêneros *'), { target: { value: 'Animation' } })
  await userEvent.click(screen.getByRole('button', { name: 'Cadastrar filme' }))
  let detail = await screen.findByRole('dialog', { name: 'Nova história' })
  await userEvent.click(within(detail).getByRole('button', { name: 'Editar filme' }))
  fireEvent.change(screen.getByLabelText('Título *'), { target: { value: 'História revisada' } })
  await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
  detail = await screen.findByRole('dialog', { name: 'História revisada' })
  await waitFor(() =>
    expect(
      screen.getAllByRole('button', { name: 'Ver detalhes de História revisada' }),
    ).toHaveLength(3),
  )
  const score = within(detail).getByLabelText('Sua nota (0 a 10)')
  await userEvent.type(score, '10')
  fireEvent.change(within(detail).getByLabelText('Sua resenha'), {
    target: { value: 'Uma ótima sessão.' },
  })
  await userEvent.click(within(detail).getByRole('button', { name: 'Publicar avaliação' }))
  await screen.findByText('Uma ótima sessão.')
  await waitFor(() => expect(screen.getAllByLabelText('Média 10.0 de 10')).toHaveLength(3))
  await userEvent.click(screen.getByRole('button', { name: 'Excluir filme' }))
  await userEvent.click(screen.getByRole('button', { name: 'Manter filme' }))
  expect(fetcher.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Excluir filme' }))
  await userEvent.click(screen.getByRole('button', { name: 'Excluir definitivamente' }))
  await screen.findByText('Filme e avaliações excluídos.')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByText('Nenhuma história por aqui. Ainda.')).toBeInTheDocument()
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(1)
})

it('abre comunidades como página principal em vez de diálogo', async () => {
  window.localStorage.removeItem('cinedata.session')
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = new URL(url).pathname
      if (path.endsWith('/comunidades')) return json([])
      if (path.endsWith('/filmes')) {
        return json({
          itens: [],
          meta: { pagina: 1, tamanho_pagina: 12, total_itens: 0, total_paginas: 0 },
        })
      }
      throw new Error(`Requisição não esperada: ${path}`)
    }),
  )

  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Comunidades' }))

  expect(await screen.findByRole('heading', { name: 'Comunidades' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: 'Comunidades' })).not.toBeInTheDocument()
  expect(screen.queryByText('Destaque editorial')).not.toBeInTheDocument()
})
