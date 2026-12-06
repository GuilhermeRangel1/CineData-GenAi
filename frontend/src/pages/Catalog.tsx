import { MobileRequestState } from '../components/MobileRequestState'
import { useCallback, useEffect, useRef, useState } from 'react'
import { listarFilmes, obterPaginaFilmesEmCache } from '../api/client'
import { Icon } from '../components/Icon'
import { MovieCard } from '../components/MovieCard'
import { useCatalogMobile } from '../hooks/useCatalogMobile'
import { useResource } from '../hooks/useResource'

const genres = [
  ['', 'Todos os filmes'],
  ['Animation', 'Animação'],
  ['Adventure', 'Aventura'],
  ['Science Fiction', 'Ficção científica'],
  ['Drama', 'Drama'],
  ['Comedy', 'Comédia'],
  ['Thriller', 'Suspense'],
] as const

const emptyAdvanced = {
  pessoa: '',
  produtora: '',
  ano_inicial: '',
  ano_final: '',
  duracao_minima: '',
  duracao_maxima: '',
  nota_minima: '',
}

function normalizeAdvanced(filters: typeof emptyAdvanced) {
  const pessoa = filters.pessoa.trim()
  const produtora = filters.produtora.trim()
  return {
    ...filters,
    pessoa: pessoa.length >= 3 ? pessoa : '',
    produtora: produtora.length >= 3 ? produtora : '',
    ano_inicial: /^\d{4}$/.test(filters.ano_inicial) ? filters.ano_inicial : '',
    ano_final: /^\d{4}$/.test(filters.ano_final) ? filters.ano_final : '',
  }
}

export function Catalog({
  genre,
  onGenre,
  onOpen,
  revision = 0,
}: {
  genre: string
  onGenre: (value: string) => void
  onOpen: (id: string) => void
  revision?: number
}) {
  const mobile = useCatalogMobile()
  const selectedGenre = genre && (genres.find(([value]) => value === genre)?.[1] ?? genre)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [order, setOrder] = useState('relevance')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [advanced, setAdvanced] = useState(emptyAdvanced)
  const [appliedAdvanced, setAppliedAdvanced] = useState(emptyAdvanced)
  const [draftOrder, setDraftOrder] = useState(order)
  const genreMenu = useRef<HTMLDetailsElement>(null)
  const filterTrigger = useRef<HTMLButtonElement>(null)
  const catalogHeading = useRef<HTMLHeadingElement>(null)
  const FilterPanel = mobile ? 'dialog' : 'div'

  useEffect(() => {
    if (!mobile) return
    function dismissOutside(event: PointerEvent) {
      const menu = genreMenu.current
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    function dismissKey(event: KeyboardEvent) {
      const menu = genreMenu.current
      if (event.key !== 'Escape' || !menu?.open) return
      menu.open = false
      if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissKey)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissKey)
    }
  }, [mobile])

  function applyFilters(filters: typeof emptyAdvanced, nextOrder = order) {
    setAppliedAdvanced(normalizeAdvanced(filters))
    setOrder(nextOrder)
    setPage(1)
  }

  function closeMobileFilters() {
    setAdvancedOpen(false)
    requestAnimationFrame(() => filterTrigger.current?.focus({ preventScroll: true }))
  }

  useEffect(() => {
    if (mobile) return
    const timer = window.setTimeout(() => {
      const next = normalizeAdvanced(advanced)
      if (Object.keys(next).some((key) => appliedAdvanced[key as keyof typeof next] !== next[key as keyof typeof next])) {
        setAppliedAdvanced(next)
        setPage(1)
      }
    }, 450)
    return () => clearTimeout(timer)
  }, [advanced, appliedAdvanced, mobile])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])
  const criarParametros = useCallback(
    (pagina: number) => {
      const params = new URLSearchParams({
        pagina: String(pagina),
        tamanho_pagina: '12',
        ordenar_por:
          order === 'recent' ? 'ano_lancamento' : order === 'title' ? 'titulo' : 'relevancia',
        direcao: order === 'title' ? 'asc' : 'desc',
      })
      params.set('priorizar_capa', 'true')
      if (query) params.set('busca', query)
      if (genre) params.set('genero', genre)
      for (const [key, value] of Object.entries(appliedAdvanced)) {
        const normalizado = key === 'nota_minima' ? value.trim().replace(',', '.') : value.trim()
        if (normalizado) params.set(key, normalizado)
      }
      return params
    },
    [query, genre, order, appliedAdvanced],
  )
  const loader = useCallback(
    (signal: AbortSignal) => listarFilmes(criarParametros(page), signal),
    [criarParametros, page],
  )
  const { data, loading, error, retry, isPreviousData } = useResource(loader, revision, true)
  const paginaEmCache = obterPaginaFilmesEmCache(criarParametros(page))
  const dadosExibidos = paginaEmCache ?? (isPreviousData ? null : data)
  const meta = dadosExibidos?.meta ?? data?.meta
  const aguardandoPagina = loading && !paginaEmCache
  useEffect(() => {
    if (!dadosExibidos || page >= dadosExibidos.meta.total_paginas) return
    void listarFilmes(criarParametros(page + 1)).then((proximaPagina) => {
      proximaPagina.itens.slice(0, 6).forEach((filme) => {
        const url = filme.url_poster ?? filme.url_backdrop
        if (url) {
          const imagem = new Image()
          imagem.src = url
        }
      })
    }).catch(() => undefined)
  }, [criarParametros, dadosExibidos, page])
  if (meta && page > Math.max(1, meta.total_paginas))
    setPage(Math.max(1, meta.total_paginas))
  function changePage(value: number) {
    setPage(value)
    if (mobile) {
      catalogHeading.current?.focus({ preventScroll: true })
      catalogHeading.current?.scrollIntoView({ block: 'start' })
    }
  }
  return (
    <section className="catalog-section" id="catalogo" aria-labelledby="catalog-title">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">ENCONTRE SUA PRÓXIMA HISTÓRIA</p>
          <h2 id="catalog-title" ref={catalogHeading} tabIndex={mobile ? -1 : undefined}>{mobile ? 'Catálogo' : 'O cinema não acaba aqui.'}</h2>
          {mobile && <p className="catalog-subtitle">O cinema não acaba aqui.</p>}
        </div>
        <label className="search">
          <Icon name="search" />
          <span className="sr-only">Buscar por título</span>
          <input
            type="search"
            placeholder="Qual filme você procura?"
            value={search}
            maxLength={100}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <div className="catalog-toolbar">
        {!mobile && <div className="genre-filters" aria-label="Filtrar por gênero">
          {genres.map(([value, label]) => (
            <button
              key={value}
              aria-pressed={genre === value}
              onClick={() => {
                setPage(1)
                onGenre(value)
              }}
            >
              {label}
            </button>
          ))}
        </div>}
        {mobile && <details className="catalog-genres" ref={genreMenu}>
          <summary aria-label={genre ? `Gêneros: ${selectedGenre}` : 'Gêneros'}>
            {selectedGenre || 'Gêneros'}
          </summary>
          <div>{genres.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={genre === value} onClick={(event) => {
              setPage(1)
              onGenre(value)
              const control = event.currentTarget.closest('details')
              if (control) {
                control.open = false
                control.querySelector('summary')?.focus()
              }
            }}>{label}</button>
          ))}</div>
        </details>}
        {!mobile && <label className="sort-control">
          <span className="sr-only">Ordenar filmes</span>
          <select
            value={order}
            onChange={(event) => {
              setOrder(event.target.value)
              setPage(1)
            }}
          >
            <option value="relevance">Mais relevantes</option>
            <option value="recent">Mais recentes</option>
            <option value="title">Título: A–Z</option>
          </select>
        </label>}
        <button
          ref={filterTrigger}
          className="advanced-filter-trigger"
          aria-expanded={advancedOpen}
          aria-controls="advanced-catalog-filters"
          onClick={() => {
            if (mobile) {
              setAdvanced(appliedAdvanced)
              setDraftOrder(order)
            }
            setAdvancedOpen((value) => !value)
          }}
        >
          <Icon name="filter" /> Filtros avançados
        </button>
      </div>
      {advancedOpen && (
        <FilterPanel className="advanced-filters" id="advanced-catalog-filters"
          aria-label={mobile ? 'Filtros avançados' : undefined}
          ref={(panel: HTMLElement | null) => {
            if (panel instanceof HTMLDialogElement && !panel.open) panel.showModal()
          }}
          onCancel={mobile ? (event) => { event.preventDefault(); closeMobileFilters() } : undefined}>

          {mobile && <>
          <div className="mobile-catalog-only catalog-filter-panel-title">
            <button type="button" className="button" onClick={closeMobileFilters} aria-label="Voltar">←</button>
            <span>Catálogo · Filtros avançados</span>
            <h2>Filtros</h2>
            <p>Combine os filtros para refinar os resultados.</p>
          </div>
          <label className="mobile-catalog-only mobile-advanced-select">
            Ordenação
            <select value={draftOrder} onChange={(event) => setDraftOrder(event.target.value)}>
              <option value="relevance">Mais relevantes</option>
              <option value="recent">Mais recentes</option>
              <option value="title">Título: A–Z</option>
            </select>
          </label>
          </>}
          <label>
            Pessoa
            <input
              value={advanced.pessoa}
              onChange={(event) => setAdvanced((value) => ({ ...value, pessoa: event.target.value }))}
              placeholder="Direção ou elenco"
              maxLength={255}
            />
          </label>
          <label>
            Produtora
            <input
              value={advanced.produtora}
              onChange={(event) => setAdvanced((value) => ({ ...value, produtora: event.target.value }))}
              placeholder="Estúdio ou distribuidora"
              maxLength={255}
            />
          </label>
          <label>
            {mobile ? 'Ano inicial' : 'Ano, de'}
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder={mobile ? 'Ex.: 2010' : undefined}
              value={advanced.ano_inicial}
              onChange={(event) => setAdvanced((value) => ({ ...value, ano_inicial: event.target.value.replace(/[^\d]/g, '') }))}
            />
          </label>
          <label>
            {mobile ? 'Ano final' : 'Ano, até'}
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder={mobile ? 'Ex.: 2024' : undefined}
              value={advanced.ano_final}
              onChange={(event) => setAdvanced((value) => ({ ...value, ano_final: event.target.value.replace(/[^\d]/g, '') }))}
            />
          </label>
          <label>
            Duração mínima
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={advanced.duracao_minima}
              onChange={(event) => setAdvanced((value) => ({ ...value, duracao_minima: event.target.value.replace(/[^\d]/g, '') }))}
              placeholder="minutos"
            />
          </label>
          <label>
            Duração máxima
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={advanced.duracao_maxima}
              onChange={(event) => setAdvanced((value) => ({ ...value, duracao_maxima: event.target.value.replace(/[^\d]/g, '') }))}
              placeholder="minutos"
            />
          </label>
          <label>
            Nota mínima
            <input
              type="text"
              inputMode="decimal"
              pattern="[0-9]*[,.]?[0-9]*"
              value={advanced.nota_minima}
              onChange={(event) => setAdvanced((value) => ({ ...value, nota_minima: event.target.value.replace(/[^\d,.]/g, '') }))}
              placeholder="0 a 10"
            />
          </label>
          <div className="advanced-filter-actions">
            <button
              className="button button-ghost"
              onClick={() => {
                setAdvanced(emptyAdvanced)
                if (mobile) {
                  applyFilters(emptyAdvanced)
                  closeMobileFilters()
                } else setPage(1)
              }}
            >
              Limpar extras
            </button>
            {mobile && <button type="button" className="button catalog-apply" onClick={() => {
              applyFilters(advanced, draftOrder)
              closeMobileFilters()
            }}>Ver resultados</button>}
          </div>
        </FilterPanel>
      )}
      <div aria-busy={aguardandoPagina}>
        {(!mobile || (!aguardandoPagina && !error)) && <p className="result-count" role="status">
          {aguardandoPagina
            ? 'Buscando histórias…'
            : error
              ? 'Catálogo indisponível'
              : `${(dadosExibidos?.meta.total_itens ?? 0).toLocaleString('pt-BR')} ${dadosExibidos?.meta.total_itens === 1 ? 'filme' : 'filmes'}${query ? ` para “${query}”` : ' para descobrir'}`}
        </p>}
        {mobile && error ? (
          <MobileRequestState title="Catálogo indisponível" text="Não foi possível carregar os filmes." onRetry={retry} />
        ) : mobile && aguardandoPagina ? (
          <MobileRequestState text="Buscando filmes…" />
        ) : error ? (
          <div className="empty-state" role="alert">
            <Icon name="film" />
            <h3>Uma pausa na sessão.</h3>
            <p>{error}</p>
            <button className="button button-light" onClick={retry}>
              Tentar novamente
            </button>
          </div>
        ) : aguardandoPagina ? (
          <div className="movie-grid">
            {Array.from({ length: 12 }, (_, i) => (
              <div className="movie-card" key={i}><div className="poster skeleton" /></div>
            ))}
          </div>
        ) : !dadosExibidos?.itens.length ? (
          <div className="empty-state">
            <Icon name="search" />
            <h3>Nenhuma história por aqui. Ainda.</h3>
            <p>
              {query || genre || Object.values(advanced).some(Boolean)
                ? 'Experimente outro título ou remova os filtros.'
                : 'Os filmes cadastrados aparecerão neste catálogo.'}
            </p>
            {(query || genre || Object.values(advanced).some(Boolean)) && (
              <button
                className="button button-light"
                onClick={() => {
                  setSearch('')
                  setQuery('')
                  setPage(1)
                  onGenre('')
                  setAdvanced(emptyAdvanced)
                  if (mobile) applyFilters(emptyAdvanced)
                }}
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <div className="movie-grid">
            {dadosExibidos.itens.map((movie) => (
              <MovieCard key={movie.id} movie={movie} onOpen={onOpen} />
            ))}
          </div>
        )}
        {!error && meta && meta.total_paginas > 0 && (
          <nav className="pagination" aria-label="Paginação do catálogo">
            <button
              className="button button-outline"
              disabled={aguardandoPagina || page === 1}
              onClick={() => changePage(page - 1)}
            >
              <Icon name="left" /> Anterior
            </button>
            <span>
              Página <strong>{page}</strong> de {meta.total_paginas.toLocaleString('pt-BR')}
            </span>
            <button
              className="button button-outline"
              disabled={aguardandoPagina || page >= meta.total_paginas}
              onClick={() => changePage(page + 1)}
            >
              Próxima <Icon name="arrow" />
            </button>
          </nav>
        )}
      </div>
    </section>
  )
}
