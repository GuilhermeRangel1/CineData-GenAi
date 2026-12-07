import { useCallback, useRef } from 'react'
import { ErroDaApi, listarFilmes } from '../api/client'
import { useResource } from '../hooks/useResource'
import { Icon } from './Icon'
import { MovieCard } from './MovieCard'
import fallbackShelves from './movieShelfFallback.json'

function isTemporary(error: unknown) {
  return error instanceof TypeError || (error instanceof ErroDaApi && error.status >= 500)
}

export function MovieShelf({
  title,
  subtitle,
  genre,
  onOpen,
  onExplore,
  revision = 0,
}: {
  title: string
  subtitle: string
  genre: string
  onOpen: (id: string) => void
  onExplore: (genre: string) => void
  revision?: number
}) {
  const loader = useCallback(
    async (signal: AbortSignal) => {
      const params = new URLSearchParams({
        genero: genre,
        tamanho_pagina: '12',
        ordenar_por: 'relevancia',
        direcao: 'desc',
        priorizar_capa: 'true',
      })
      try {
        return { movies: (await listarFilmes(params, signal)).itens, fallback: false }
      } catch (error) {
        if (signal.aborted || !isTemporary(error)) throw error
      }

      await new Promise((resolve) => window.setTimeout(resolve, 700))
      signal.throwIfAborted()
      try {
        return { movies: (await listarFilmes(params, signal)).itens, fallback: false }
      } catch (error) {
        const selection = fallbackShelves[genre as keyof typeof fallbackShelves]
        if (signal.aborted || !isTemporary(error) || !selection) throw error
        return {
          movies: selection.map((movie) => ({
            ...movie,
            url_backdrop: null,
            generos: [],
            nota_media: null,
            quantidade_avaliacoes: 0,
          })),
          fallback: true,
        }
      }
    },
    [genre],
  )
  const { data, loading, error, retry } = useResource(loader, revision)
  const rail = useRef<HTMLDivElement>(null)
  const pageScrollBeforePointer = useRef<number | null>(null)
  function preparePointerNavigation(button: HTMLButtonElement) {
    pageScrollBeforePointer.current = window.scrollY
    button.focus({ preventScroll: true })
  }
  function scroll(direction: number) {
    const currentRail = rail.current
    if (!currentRail) return
    const pageScroll = pageScrollBeforePointer.current ?? window.scrollY
    currentRail.scrollTo({
      left: currentRail.scrollLeft + direction * currentRail.clientWidth * 0.85,
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    })
    window.requestAnimationFrame(() => {
      pageScrollBeforePointer.current = null
      if (window.scrollY !== pageScroll) {
        const root = document.documentElement
        const previousBehavior = root.style.scrollBehavior
        root.style.scrollBehavior = 'auto'
        window.scrollTo(0, pageScroll)
        root.style.scrollBehavior = previousBehavior
      }
    })
  }
  return (
    <section className="shelf" aria-label={title} aria-busy={loading}>
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="shelf-actions">
          <button className="text-button" onClick={() => onExplore(genre)}>
            Explorar <Icon name="arrow" />
          </button>
          <button
            type="button"
            className="icon-button shelf-prev"
            aria-label={`Filmes anteriores: ${title}`}
            onPointerDown={(event) => preparePointerNavigation(event.currentTarget)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => scroll(-1)}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`Próximos filmes: ${title}`}
            onPointerDown={(event) => preparePointerNavigation(event.currentTarget)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => scroll(1)}
          >
            <Icon name="arrow" />
          </button>
        </div>
      </div>
      {error ? (
        <div className="inline-state" role="alert">
          <p>{error}</p>
          <button className="text-button" onClick={retry}>
            Tentar novamente
          </button>
        </div>
      ) : loading ? (
        <div className="movie-rail" aria-label="Carregando filmes">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="poster skeleton" key={i} />
          ))}
        </div>
      ) : data?.movies.length ? (
        <>
          {data.fallback && (
            <p className="muted" role="status">
              Mostrando a seleção de reserva.{' '}
              <button className="text-button" onClick={retry}>Atualizar coleção</button>
            </p>
          )}
          <div className="movie-rail" ref={rail}>
            {data.movies.map((movie) => (
              <MovieCard key={movie.id} movie={movie} onOpen={onOpen} showRatings={!data.fallback} />
            ))}
          </div>
        </>
      ) : (
        <p className="muted">Ainda não há filmes nesta seleção.</p>
      )}
    </section>
  )
}
