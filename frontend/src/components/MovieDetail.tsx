import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { adicionarFilmeALista, ErroDaApi, listarListas, obterFilme, obterMinhaAvaliacao, obterTrailerFilme, removerFilme } from '../api/client'
import { useCatalogMobile } from '../hooks/useCatalogMobile'
import { useResource } from '../hooks/useResource'
import { useMutation } from '../hooks/useMutation'
import { MobileRequestState } from './MobileRequestState'
import { Icon } from './Icon'
import backArrow from '../assets/mobile/arrow-left.svg'
import { Dialog } from './Dialog'
import { MobileTrailer } from './MobileTrailer'
import { MovieForm } from './MovieForm'
import { ReviewForm } from './ReviewForm'
import { youtubeEmbedUrl } from '../lib/youtube'
import type { AvaliacaoLeitura, ListaLeitura, UsuarioLeitura } from '../types/api'

const number = (value: number | null | undefined) =>
  value == null ? 'Não informado' : value.toLocaleString('pt-BR')

export function MovieDetail({
  id,
  onClose,
  onChanged,
  onDeleted,
  usuario = null,
  onLoginRequested = () => undefined,
  onOpenLists = () => undefined,
  mobileNavigation,
  initialMode,
}: {
  id: string
  onClose: () => void
  onChanged?: () => void
  onDeleted?: () => void
  usuario?: UsuarioLeitura | null
  onLoginRequested?: () => void
  onOpenLists?: () => void
  mobileNavigation?: ReactNode
  initialMode?: 'edit' | 'delete'
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>(() => usuario?.role === 'admin' ? initialMode ?? 'view' : 'view')
  const compact = useCatalogMobile()
  const [mobileAction, setMobileAction] = useState<'save' | 'review' | null>(null)
  const mobilePane = compact ? mobileAction : null
  const detailDialog = useRef<HTMLDivElement>(null)
  const detailPosition = useRef(0)
  const [listsFailed, setListsFailed] = useState(false)
  const [listAttempt, setListAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failedCoverUrl, setFailedCoverUrl] = useState('')
  const [personalLists, setPersonalLists] = useState<ListaLeitura[] | null>(() => usuario ? null : [])
  const [selectedListId, setSelectedListId] = useState('')
  const [savedListName, setSavedListName] = useState('')
  const [externalTrailerUrl, setExternalTrailerUrl] = useState<string | null>(null)
  const [trailerLookupFailed, setTrailerLookupFailed] = useState(false)
  const [trailerLookupAttempt, setTrailerLookupAttempt] = useState(0)
  const [myReview, setMyReview] = useState<AvaliacaoLeitura | null>(null)
  const focusAfterChange = useRef(false)
  const feedback = useRef<HTMLParagraphElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const deletion = useMutation()
  const listMutation = useMutation()
  const loader = useCallback((signal: AbortSignal) => obterFilme(id, signal), [id])
  const { data: movie, loading, error, retry } = useResource(loader)
  useEffect(() => {
    if (mode === 'view' && !loading && focusAfterChange.current) {
      ;(feedback.current ?? editButton.current)?.focus()
      focusAfterChange.current = false
    }
  }, [mode, loading, error])
  useEffect(() => {
    if (!usuario) return
    const controller = new AbortController()
    void listarListas(controller.signal)
      .then((lists) => {
        if (!controller.signal.aborted) setPersonalLists(Array.isArray(lists) ? lists : [])
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPersonalLists([])
          setListsFailed(true)
        }
      })
    return () => controller.abort()
  }, [listAttempt, usuario])
  useEffect(() => {
    if (!usuario) {
      setMyReview(null)
      return
    }
    const controller = new AbortController()
    void obterMinhaAvaliacao(id, controller.signal)
      .then((review) => {
        if (!controller.signal.aborted) setMyReview(review)
      })
      .catch(() => {
        if (!controller.signal.aborted) setMyReview(null)
      })
    return () => controller.abort()
  }, [id, usuario])
  useEffect(() => {
    if (!movie || movie.url_trailer) return
    const controller = new AbortController()
    void obterTrailerFilme(movie.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setExternalTrailerUrl(data.url_trailer)
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setExternalTrailerUrl(null)
        setTrailerLookupFailed(!(cause instanceof ErroDaApi && cause.status === 404))
      })
    return () => controller.abort()
  }, [movie, trailerLookupAttempt])
  const people = (role: string) =>
    movie?.pessoas
      .filter((person) => person.papel === role)
      .map((person) => person.nome)
      .join(', ') || 'Não informado'
  const coverUrl = movie?.url_backdrop ?? movie?.url_poster
  const trailerUrl = youtubeEmbedUrl(movie?.url_trailer ?? externalTrailerUrl ?? '')
  const selectedList = personalLists?.find((list) => list.id === selectedListId)
  function openMobileAction(action: 'save' | 'review') {
    if (!usuario) {
      onLoginRequested()
      return
    }
    const dialog = detailDialog.current?.closest('dialog')
    detailPosition.current = dialog?.scrollTop ?? 0
    setMobileAction(action)
    dialog?.scrollTo({ top: 0 })
  }

  function closeMobileAction() {
    if (busy || listMutation.pending) return
    setMobileAction(null)
    requestAnimationFrame(() => {
      const dialog = detailDialog.current?.closest('dialog')
      dialog?.scrollTo({ top: detailPosition.current })
      dialog?.querySelector<HTMLElement>(`[data-mobile-action="${mobileAction}"]`)?.focus({ preventScroll: true })
    })
  }

  function saveToSelectedList() {
    if (!selectedList) return
    void listMutation.run(
      () => adicionarFilmeALista(selectedList.id, id),
      () => setSavedListName(selectedList.nome),
    )
  }
  return (
    <Dialog
      title={
        mode === 'edit'
          ? 'Editar filme'
          : mode === 'delete'
            ? 'Excluir filme'
            : (movie?.titulo ?? 'Detalhes do filme')
      }
      onClose={mobilePane ? closeMobileAction : onClose}
      className={`detail-dialog ${mode === 'view' ? 'detail-dialog--view' : ''} ${mobilePane ? `detail-dialog--${mobilePane}` : ''}`}
      busy={busy || deletion.pending || listMutation.pending}
    >
      {notice && (
        <p ref={feedback} tabIndex={-1} className="success-message detail-notice" role="status">
          {notice}
        </p>
      )}
      {mode === 'edit' && movie ? (
        <MovieForm
          movie={movie}
          onBusyChange={setBusy}
          onCancel={() => {
            focusAfterChange.current = true
            setMode('view')
          }}
          onSaved={() => {
            focusAfterChange.current = true
            setMode('view')
            setNotice('Alterações salvas.')
            retry()
            onChanged?.()
          }}
        />
      ) : mode === 'delete' && movie ? (
        <div className="editor-body delete-confirmation">
          {compact ? <>
            <div className="movie-editor-mobile-header">
              <button className="button" type="button" aria-label="Voltar" onClick={onClose}
                disabled={deletion.pending}><img width={21} height={21} src={backArrow} alt="" /></button>
              <span>Excluir filme?</span>
            </div>
            <h2>Excluir filme?</h2>
            <div className="mobile-request-error movie-delete-card">
              <span className="mobile-request-error-icon"><Icon name="close" /></span>
              <h3>Excluir filme?</h3>
              <p>O filme e as avaliações associadas serão removidos do catálogo.</p>
            </div>
          </> : <>
          <p className="eyebrow">GESTÃO DO CATÁLOGO</p>
          <h2>Excluir este filme?</h2>
          <p>
            Você vai excluir <strong>{movie.titulo}</strong> e suas avaliações. Esta ação não pode
            ser desfeita.
          </p>
          </>}
          {deletion.error && (
            <p role="alert" className="form-error">
              {deletion.error}
            </p>
          )}
          <div className="form-actions">
            <button
              className="button button-outline"
              autoFocus
              disabled={deletion.pending}
              onClick={() => {
                focusAfterChange.current = true
                setMode('view')
              }}
            >
              Manter filme
            </button>
            <button
              className="button button-danger"
              disabled={deletion.pending}
              onClick={() =>
                void deletion.run(
                  () => removerFilme(id),
                  () => {
                    onDeleted?.()
                    onClose()
                  },
                )
              }
            >
              {deletion.pending ? 'Excluindo…' : 'Excluir definitivamente'}
            </button>
          </div>
        </div>
      ) : compact && mode === 'view' && (loading || error) ? (
        <div className="mobile-detail-state">
          <div className="detail-mobile-heading">
            <button className="button" type="button" aria-label="Voltar" onClick={onClose}>
              <img width={21} height={21} src={backArrow} alt="" />
            </button>
            <span>Filme · {loading ? 'Carregando' : 'Erro'}</span>
          </div>
          <div className="mobile-detail-state-content">
            <h2>Detalhe do filme</h2>
            {loading ? <MobileRequestState text="Carregando ficha e avaliações…" /> :
              <MobileRequestState title="Não foi possível abrir o filme"
                text="Você pode tentar novamente ou voltar ao catálogo." onRetry={retry} />}
          </div>
          {mobileNavigation}
        </div>
      ) : loading ? (
        <p className="dialog-state" role="status">
          Preparando os detalhes…
        </p>
      ) : error ? (
        <div className="dialog-state" role="alert">
          <h2>Não foi possível abrir o filme.</h2>
          <p>{error}</p>
          <button className="button button-light" onClick={retry}>
            Tentar novamente
          </button>
        </div>
      ) : (
        movie && (
          <>
            {compact && <div className="detail-mobile-heading" ref={detailDialog}>
              <button className="button" onClick={mobilePane ? closeMobileAction : onClose} disabled={busy || listMutation.pending}>Voltar</button>
              <span>{mobilePane === 'save' ? 'Salvar na lista' : mobilePane === 'review' ? 'Avaliar filme' : 'Detalhe do filme'}</span>
            </div>}
            <div className="detail-cover">
              {compact && movie.url_poster && failedCoverUrl !== movie.url_poster && <img className="detail-mobile-poster" src={movie.url_poster} alt="" referrerPolicy="no-referrer" onError={() => setFailedCoverUrl(movie.url_poster ?? '')} />}
              {!compact && coverUrl && failedCoverUrl !== coverUrl && (
                <img
                  className="catalog-desktop-only"
                  src={coverUrl.replace('/t/p/w1280/', '/t/p/w780/')}
                  alt=""
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => {
                    setFailedCoverUrl(coverUrl)
                  }}
                />
              )}
              <div className="detail-cover-shade" />
              <div className="detail-title">
                <p className="eyebrow">DENTRO DA HISTÓRIA</p>
                <h2>{movie.titulo}</h2>
                <p>
                  {movie.ano_lancamento ?? 'Ano não informado'} ·{' '}
                  {compact && movie.generos.length > 0
                    ? movie.generos.map((genre) => genre.nome).join(', ')
                    : movie.duracao_minutos == null
                      ? 'Duração não informada'
                      : `${movie.duracao_minutos} min`}
                </p>
              </div>
            </div>
            <div className="detail-body">
              {usuario?.role === 'admin' && (
                <div className="management-actions">
                  <span>GESTÃO DO FILME</span>
                  <button
                    ref={editButton}
                    className="button button-outline"
                    disabled={busy}
                    onClick={() => {
                      setNotice('')
                      setMode('edit')
                    }}
                  >
                    Editar filme
                  </button>
                  <button
                    className="text-button danger-text"
                    disabled={busy}
                    onClick={() => {
                      setNotice('')
                      setMode('delete')
                    }}
                  >
                    Excluir filme
                  </button>
                </div>
              )}
              <div className="detail-summary">
                <div className="detail-genres">
                  {movie.generos.map((genre) => (
                    <span key={genre.id}>{genre.nome}</span>
                  ))}
                </div>
                <div className="detail-rating">
                  <strong>{movie.nota_media?.toFixed(1) ?? '—'}</strong>
                  <span>
                    / 10
                    <br />
                    {movie.quantidade_avaliacoes}{' '}
                    {movie.quantidade_avaliacoes === 1 ? 'avaliação' : 'avaliações'}
                  </span>
                </div>
              </div>
              <section className="save-to-list" aria-labelledby="save-to-list-title">
                <div>
                  <p className="eyebrow">SUA CURADORIA</p>
                  <h3 id="save-to-list-title">Salvar em uma lista</h3>
                </div>
                {!usuario ? (
                  <button className="button button-outline" onClick={onLoginRequested}>Entrar para salvar</button>
                ) : compact && listsFailed ? (
                  <div role="alert">
                    <p>Não foi possível carregar suas listas.</p>
                    <button type="button" className="button button-outline" onClick={() => {
                      setPersonalLists(null)
                      setListsFailed(false)
                      setListAttempt((value) => value + 1)
                    }}>Tentar novamente</button>
                  </div>
                ) : personalLists === null ? (
                  <p className="muted">Carregando suas listas…</p>
                ) : personalLists.length === 0 ? (
                  <p className="muted">Você ainda não criou uma lista. <button className="text-button" onClick={onOpenLists}>Criar uma lista</button></p>
                ) : (
                  <div className="list-picker">
                    <label htmlFor="movie-list-picker">Escolha uma lista
                      <select id="movie-list-picker" value={selectedListId} onChange={(event) => setSelectedListId(event.target.value)} disabled={listMutation.pending}>
                        <option value="">Selecione uma lista</option>
                        {personalLists.map((list) => <option key={list.id} value={list.id}>{list.nome} · {list.quantidade_filmes} {list.quantidade_filmes === 1 ? 'filme' : 'filmes'}</option>)}
                      </select>
                    </label>
                    <button className="button button-outline" disabled={!selectedList || listMutation.pending} onClick={saveToSelectedList}>{listMutation.pending ? 'Salvando…' : 'Salvar na lista'}</button>
                  </div>
                )}
                {savedListName && <p className="success-message" role="status">Adicionado a {savedListName}.</p>}
                {mobilePane === 'save' && savedListName && <button className="button button-outline" type="button" onClick={onOpenLists}>Ver minhas listas</button>}
                {listMutation.error && <p className="form-error" role="alert">{listMutation.error}</p>}
              </section>
              <section className="detail-synopsis">
                <h3>Sinopse</h3>
                <p className="synopsis">{movie.sinopse || 'Ainda não há sinopse para este filme.'}</p>
              </section>
              {compact && !trailerUrl && trailerLookupFailed && <section className="mobile-film-trailer" aria-label="Trailer oficial">
                <p role="status">Não foi possível carregar o trailer.</p>
                <button type="button" className="button" onClick={() => {
                  setTrailerLookupFailed(false)
                  setTrailerLookupAttempt((value) => value + 1)
                }}>Tentar novamente</button>
              </section>}
              {trailerUrl && (compact ? (
                <MobileTrailer key={trailerUrl} id={new URL(trailerUrl).pathname.split('/').at(-1) ?? ''} title={movie.titulo}
                  cover={coverUrl} fallback={movie.url_poster} />
              ) : (
                <section className="movie-trailer" aria-label="Trailer">
                  <h3>Trailer oficial</h3>
                  <iframe
                    title={`Trailer de ${movie.titulo}`}
                    src={trailerUrl}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </section>
              ))}
              <dl className="credits">
                <div>
                  <dt>Direção</dt>
                  <dd>{people('Diretor')}</dd>
                </div>
                <div>
                  <dt>Elenco</dt>
                  <dd>{people('Ator')}</dd>
                </div>
                <div>
                  <dt>Roteiro</dt>
                  <dd>{people('Roteirista')}</dd>
                </div>
                <div>
                  <dt>Produção</dt>
                  <dd>
                    {movie.produtoras.map((company) => company.nome).join(', ') || 'Não informado'}
                  </dd>
                </div>
                <div>
                  <dt>Lançamento</dt>
                  <dd>
                    {movie.data_lancamento
                      ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(
                          new Date(movie.data_lancamento),
                        )
                      : 'Não informado'}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{movie.status_filme || 'Não informado'}</dd>
                </div>
              </dl>
              {movie.desempenho && (
                <details className="performance">
                  <summary>Bilheteria e outros números</summary>
                  <dl className="credits">
                    {(['usd', 'brl'] as const).map((currency) => (
                      <div key={currency}>
                        <dt>Orçamento / receita / lucro ({currency.toUpperCase()})</dt>
                        <dd>
                          {number(movie.desempenho?.[`orcamento_${currency}`])} /{' '}
                          {number(movie.desempenho?.[`receita_${currency}`])} /{' '}
                          {number(movie.desempenho?.[`lucro_${currency}`])}
                        </dd>
                      </div>
                    ))}
                    <div>
                      <dt>TMDB</dt>
                      <dd>
                        {number(movie.desempenho.nota_tmdb)} / 10 ·{' '}
                        {number(movie.desempenho.quantidade_tmdb)} avaliações
                      </dd>
                    </div>
                    <div>
                      <dt>IMDb</dt>
                      <dd>
                        {number(movie.desempenho.nota_imdb)} / 10 ·{' '}
                        {number(movie.desempenho.quantidade_imdb)} avaliações
                      </dd>
                    </div>
                    <div>
                      <dt>Popularidade</dt>
                      <dd>{number(movie.desempenho.popularidade)}</dd>
                    </div>
                  </dl>
                </details>
              )}
              <section className="reviews" id="movie-reviews">
                <p className="eyebrow">OUTROS OLHARES</p>
                <h3>{mobilePane === 'review' ? movie.titulo : 'O que acharam do filme'}</h3>
                {usuario ? (
                  <ReviewForm
                    key={myReview?.id ?? `nova-${id}`}
                    movieId={id}
                    initialReview={myReview}
                    onBusyChange={setBusy}
                    onSaved={() => {
                      focusAfterChange.current = true
                      setNotice(mobilePane ? 'Avaliação salva.' : 'Avaliação publicada. Sua nota já faz parte da média.')
                      if (mobilePane) setMobileAction(null)
                      void obterMinhaAvaliacao(id).then(setMyReview).catch(() => setMyReview(null))
                      retry()
                      onChanged?.()
                    }}
                    onDeleted={() => {
                      focusAfterChange.current = true
                      setNotice('Avaliação removida. A média do filme foi atualizada.')
                      if (mobilePane) setMobileAction(null)
                      setMyReview(null)
                      retry()
                      onChanged?.()
                    }}
                  />
                ) : (
                  <div className="review-login-prompt">
                    <p className="muted">Entre na sua conta para publicar uma avaliação.</p>
                    <button className="button button-outline" onClick={onLoginRequested}>
                      Entrar para avaliar
                    </button>
                  </div>
                )}
                {!mobilePane && (movie.avaliacoes.length ? (
                  <ul>
                    {movie.avaliacoes.map((review) => (
                      <li key={review.id}>
                        <div>
                          <strong>{review.nome}</strong>
                          <span>{review.nota.toFixed(1)} / 10</span>
                        </div>
                        <p>{review.comentario}</p>
                        <time dateTime={review.criada_em}>
                          {new Intl.DateTimeFormat('pt-BR').format(new Date(review.criada_em))}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Este filme ainda não tem resenhas.</p>
                ))}
              </section>
            </div>
            {compact && <div className="detail-mobile-actions">
              <button className="button" type="button" data-mobile-action="save" onClick={() => openMobileAction('save')}>Salvar</button>
              <button className="button" type="button" data-mobile-action="review" onClick={() => openMobileAction('review')}>Avaliar</button>
            </div>}
          </>
        )
      )}
    </Dialog>
  )
}
