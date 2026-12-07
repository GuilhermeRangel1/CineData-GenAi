import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { MovieShelf } from './MovieShelf'
import { json, movie } from '../test/movie'

function openShelf() {
  render(<MovieShelf title="Ficção" subtitle="" genre="Science Fiction" onOpen={vi.fn()} onExplore={vi.fn()} />)
}

it('repete automaticamente a consulta da coleção após um erro temporário', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ itens: [movie] }))
  vi.stubGlobal('fetch', fetcher)
  openShelf()

  expect(await screen.findByRole('button', { name: `Ver detalhes de ${movie.titulo}` })).toBeInTheDocument()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('mantém uma seleção navegável caso a API continue indisponível', async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError('offline'))
  vi.stubGlobal('fetch', fetcher)
  openShelf()

  const status = await screen.findByRole('status')
  expect(status).toHaveTextContent('Mostrando a seleção de reserva')
  expect(screen.getAllByRole('button', { name: /Ver detalhes de/ })).toHaveLength(6)
  expect(fetcher).toHaveBeenCalledTimes(2)

  fetcher.mockResolvedValueOnce(json({ itens: [movie] }))
  await userEvent.click(screen.getByRole('button', { name: 'Atualizar coleção' }))
  expect(await screen.findByRole('button', { name: `Ver detalhes de ${movie.titulo}` })).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
