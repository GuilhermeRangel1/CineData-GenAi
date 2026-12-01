import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ErroDaApi, obterDetalheMinhaRespostaGenAi } from '../api/client'
import { GenAiResponseDetails } from './GenAiResponseDetails'

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client')
  return { ...actual, obterDetalheMinhaRespostaGenAi: vi.fn() }
})

it('loads owner-scoped response details and keeps SQL collapsed until requested', async () => {
  vi.mocked(obterDetalheMinhaRespostaGenAi).mockResolvedValue({
    request_id: 'own-request-1',
    duracao_ms: 940,
    origem: 'gold',
    filtros: { ano: 2023, generos: ['Drama', 'Animação'] },
    sql_executado: 'SELECT title FROM films WHERE year = ?;',
    linhas_retornadas: 4,
  })
  const user = userEvent.setup()
  render(<GenAiResponseDetails requestId="own-request-1" />)

  await user.click(screen.getByRole('button', { name: 'Detalhes da resposta' }))
  expect(await screen.findByText('940 ms')).toBeInTheDocument()
  expect(screen.getByText('Dados do catálogo')).toBeInTheDocument()
  expect(screen.getByText('Ano: 2023')).toBeInTheDocument()
  const sqlDetails = screen.getByText('Ver SQL executado').closest('details')
  expect(sqlDetails).not.toHaveAttribute('open')
  expect(screen.getByText('Valores literais podem estar ocultados por privacidade.')).toBeInTheDocument()
  await user.click(screen.getByText('Ver SQL executado'))
  expect(sqlDetails).toHaveAttribute('open')
  expect(obterDetalheMinhaRespostaGenAi).toHaveBeenCalledWith('own-request-1', expect.any(AbortSignal))
  expect(screen.queryByText(/tokens|custo|provedor/i)).not.toBeInTheDocument()
})

it('shows a safe not-found state for unavailable owner-scoped details', async () => {
  vi.mocked(obterDetalheMinhaRespostaGenAi).mockRejectedValue(new ErroDaApi('Not found', 404))
  const user = userEvent.setup()
  render(<GenAiResponseDetails requestId="not-owned" />)
  await user.click(screen.getByRole('button', { name: 'Detalhes da resposta' }))
  expect(await screen.findByText('Os detalhes desta resposta não estão disponíveis.')).toBeInTheDocument()
})
