import { useEffect, useState } from 'react'
import { enviarSolicitacaoAmizade, listarListasPublicasDoPerfil, listarSolicitacoesAmizade, obterPerfilPublico, removerAmigo } from '../api/client'
import type { PerfilPublico, PessoaComunidade, SolicitacaoAmizade, UsuarioLeitura } from '../types/api'
import { Dialog } from './Dialog'
import { Icon } from './Icon'

type PessoaComAvatar = Pick<PessoaComunidade, 'nome' | 'avatar_url'>

export function PersonAvatar({ person }: { person: PessoaComAvatar }) {
  return person.avatar_url ? <img className="community-avatar" src={person.avatar_url} alt="" /> : <span className="community-avatar community-avatar-fallback" aria-hidden="true">{person.nome.slice(0, 1).toUpperCase()}</span>
}

export function PublicProfile({ person, onClose, onOpenMovie, viewer, onFriendRequest, onFriendRemoved, relation }: {
  person: PessoaComunidade
  onClose: () => void
  onOpenMovie: (id: string) => void
  viewer?: UsuarioLeitura | null
  onFriendRequest?: (request: SolicitacaoAmizade) => void
  onFriendRemoved?: () => void
  relation?: 'amigo' | SolicitacaoAmizade | null
}) {
  const [profile, setProfile] = useState<PerfilPublico | null>(null)
  const [error, setError] = useState('')
  const [requestError, setRequestError] = useState('')
  const [requestBusy, setRequestBusy] = useState(false)
  const [loadedRelation, setLoadedRelation] = useState<SolicitacaoAmizade | null>()
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const viewerId = viewer?.id
  const currentRelation = relation === undefined ? loadedRelation : relation
  const isFriend = currentRelation === 'amigo' || currentRelation?.status === 'aceita'
  const pendingRequest = currentRelation !== 'amigo' && currentRelation?.status === 'pendente' && currentRelation.direcao === 'enviada'

  useEffect(() => {
    if (!viewerId || viewerId === person.id || relation !== undefined) return
    const controller = new AbortController()
    void listarSolicitacoesAmizade(controller.signal)
      .then((requests) => setLoadedRelation(requests.find((item) => item.pessoa.id === person.id) ?? null))
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setRequestError(failure.message)
      })
    return () => controller.abort()
  }, [person.id, relation, viewerId])
  const [selectedList, setSelectedList] = useState<PerfilPublico['listas_publicas'][number] | null>(null)
  const [listPage, setListPage] = useState(0)
  const [pageResult, setPageResult] = useState<{
    page: number
    lists: PerfilPublico['listas_publicas']
    error?: string
  } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void obterPerfilPublico(person.id, controller.signal)
      .then(setProfile)
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message) })
    return () => controller.abort()
  }, [person.id])
  useEffect(() => {
    if (listPage < 2) return
    const controller = new AbortController()
    void listarListasPublicasDoPerfil(person.id, listPage, controller.signal)
      .then((lists) => setPageResult({ page: listPage, lists }))
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setPageResult({ page: listPage, lists: [], error: failure.message })
      })
    return () => controller.abort()
  }, [person.id, listPage])

  const lists = profile?.listas_publicas.slice(0, 6) ?? []
  const listCount = profile?.quantidade_listas ?? profile?.listas_publicas.length ?? 0
  const pageCount = Math.ceil(listCount / 6)
  const currentPage = listPage === 1 ? { lists, error: undefined } : pageResult?.page === listPage ? pageResult : null

  function openListPage(page: number) {
    setPageResult(null)
    setListPage(page)
  }

  const communities = profile?.comunidades ?? []
  const recentReviews = profile?.avaliacoes.slice(0, 5) ?? []
  async function sendFriendRequest() {
    setRequestBusy(true)
    setRequestError('')
    try {
      const request = await enviarSolicitacaoAmizade(person.id)
      onFriendRequest?.(request)
      setLoadedRelation(request)
    } catch (failure) {
      setRequestError(failure instanceof Error ? failure.message : 'Não foi possível enviar o pedido.')
    } finally {
      setRequestBusy(false)
    }
  }
  async function removeFriend() {
    setRequestBusy(true)
    setRequestError('')
    try {
      await removerAmigo(person.id)
      setLoadedRelation(null)
      setProfile((current) => current ? {
        ...current,
        quantidade_amigos: Math.max(0, current.quantidade_amigos - 1),
      } : current)
      onFriendRemoved?.()
      setConfirmRemoval(false)
    } catch (failure) {
      setRequestError(failure instanceof Error ? failure.message : 'Não foi possível remover a amizade.')
    } finally {
      setRequestBusy(false)
    }
  }

  return (
    <Dialog title={`Perfil de ${person.nome}`} className="public-profile-dialog" onClose={onClose}>
      <div className="public-profile">
        <span className="social-mobile-only social-dialog-heading">Perfil público</span>
        <header className="public-profile-hero"><PersonAvatar person={profile ?? person} /><div className="public-profile-identity"><p className="eyebrow">PERFIL CINEDATA</p><h2>{profile?.nome ?? person.nome}</h2><span>Filmes, listas e espaços que fazem parte deste perfil.</span></div>{viewerId && viewerId !== person.id && <div className="public-profile-friend-action">
          {isFriend ? <button type="button" className="public-profile-friend-action-button"
            onClick={() => { setRequestError(''); setConfirmRemoval(true) }}
            aria-label={`Remover amizade com ${person.nome}`} title="Remover amizade">
            <Icon name="userMinus" />
          </button> : pendingRequest ? <span className="public-profile-friend-sent" role="status">Pedido enviado</span>
            : currentRelation === null && <button type="button" className="public-profile-friend-action-button"
              onClick={() => void sendFriendRequest()} disabled={requestBusy}
              aria-label={`Enviar pedido de amizade para ${person.nome}`} title="Adicionar amigo">
              <Icon name="userPlus" />
            </button>}
        </div>}</header>
        {requestError && !confirmRemoval && <p className="form-error" role="alert">{requestError}</p>}
        {error ? <p className="form-error" role="alert">{error}</p> : !profile ? <p role="status">Carregando perfil…</p> : <>
          <div className="public-profile-stats"><span><strong>{profile.quantidade_amigos}</strong><small>{profile.quantidade_amigos === 1 ? 'amigo' : 'amigos'}</small></span><span><strong>{listCount}</strong><small>{listCount === 1 ? 'lista pública' : 'listas públicas'}</small></span><span><strong>{communities.length}</strong><small>{communities.length === 1 ? 'comunidade' : 'comunidades'}</small></span></div>
          <div className="public-profile-body">
            <section><div className="public-profile-section-title"><h3>Comunidades</h3></div>{communities.length === 0 ? <p>Nenhuma comunidade pública por aqui.</p> : <div className="public-profile-communities">{communities.map((community) => <article key={community.id}><span aria-hidden="true">{community.nome.slice(0, 1).toUpperCase()}</span><div><strong>{community.nome}</strong><p>{community.descricao}</p></div></article>)}</div>}</section>
            <section><div className="public-profile-section-title"><h3>Últimas avaliações</h3></div>{recentReviews.length === 0 ? <p>Nenhuma avaliação pública.</p> : <div className="public-profile-reviews">{recentReviews.map((review) => <button key={review.id} onClick={() => onOpenMovie(review.filme.id)} aria-label={`Ver ${review.filme.titulo}, nota ${review.nota} de 10`}><ProfilePoster title={review.filme.titulo} url={review.filme.url_poster} /><span><small>{review.filme.ano_lancamento ?? 'ANO NÃO INFORMADO'}</small><strong>{review.filme.titulo}</strong><em>{review.comentario || 'Sem comentário.'}</em></span><b>{review.nota}<small>/10</small></b></button>)}</div>}</section>
            <section><div className="public-profile-section-title"><h3>Listas públicas</h3></div>{lists.length === 0 ? <p>Nenhuma lista pública.</p> : <div className="public-profile-lists">{lists.map((list) => <article key={list.id}><header><button className="public-profile-list-title" onClick={() => setSelectedList(list)}>{list.nome}</button><span>{list.quantidade_filmes} {list.quantidade_filmes === 1 ? 'filme' : 'filmes'}</span></header>{list.filmes.length === 0 ? <p>Lista ainda vazia.</p> : <div>{list.filmes.slice(0, 6).map((movie) => <button key={movie.id} onClick={() => onOpenMovie(movie.id)} aria-label={`Ver ${movie.titulo}`}><ProfilePoster title={movie.titulo} url={movie.url_poster} /><span>{movie.titulo}</span></button>)}</div>}</article>)}</div>}{listCount > lists.length && <button type="button" className="button button-outline profile-all-lists" onClick={() => openListPage(1)}>Ver todas as listas</button>}</section>
          </div>
        </>}
      </div>
      {confirmRemoval && <Dialog title="Remover amizade" className="editor-dialog" busy={requestBusy} onClose={() => setConfirmRemoval(false)}>
        <section className="profile-list-detail">
          <h2>Remover amizade?</h2>
          <p>Você e {person.nome} deixarão de aparecer na lista de amigos um do outro.</p>
          {requestError && <p className="form-error" role="alert">{requestError}</p>}
          <div className="profile-list-pagination">
            <button type="button" className="button button-outline" onClick={() => setConfirmRemoval(false)} disabled={requestBusy}>Cancelar</button>
            <button type="button" className="button community-enter" onClick={() => void removeFriend()} disabled={requestBusy}>{requestBusy ? 'Removendo…' : 'Remover amizade'}</button>
          </div>
        </section>
      </Dialog>}
      {listPage > 0 && <Dialog title={`Listas públicas de ${person.nome}`} className="profile-list-dialog" onClose={() => openListPage(0)}>
        <section className="profile-list-detail">
          <h2>Listas públicas</h2>
          <p>{listCount} listas de {person.nome}</p>
          {!currentPage ? <p role="status">Carregando listas…</p> : currentPage.error
            ? <p role="alert">{currentPage.error}</p>
            : <div className="public-profile-lists">{currentPage.lists.map((list) => (
              <article key={list.id}><header>
                <button type="button" className="public-profile-list-title" onClick={() => setSelectedList(list)}>{list.nome}</button>
                <span>{list.quantidade_filmes} {list.quantidade_filmes === 1 ? 'filme' : 'filmes'}</span>
              </header></article>
            ))}</div>}
          <nav className="profile-list-pagination" aria-label="Páginas de listas públicas">
            <button type="button" className="button button-outline" disabled={listPage === 1} onClick={() => openListPage(listPage - 1)}>Anterior</button>
            <span aria-live="polite">{listPage} de {pageCount}</span>
            <button type="button" className="button button-outline" disabled={listPage >= pageCount} onClick={() => openListPage(listPage + 1)}>Próxima</button>
          </nav>
        </section>
      </Dialog>}
      {selectedList && <Dialog title={selectedList.nome} className="profile-list-dialog" onClose={() => setSelectedList(null)}>
        <section className="profile-list-detail">
          <p className="eyebrow">LISTA PÚBLICA</p>
          <h2>{selectedList.nome}</h2>
          <p>{selectedList.quantidade_filmes} {selectedList.quantidade_filmes === 1 ? 'filme' : 'filmes'}</p>
          {selectedList.filmes.length === 0 ? <p>Esta lista ainda está vazia.</p> : <div className="profile-list-detail-grid">{selectedList.filmes.map((movie) => <button key={movie.id} onClick={() => { setSelectedList(null); onOpenMovie(movie.id) }} aria-label={`Ver ${movie.titulo}`}><ProfilePoster title={movie.titulo} url={movie.url_poster} /><span>{movie.titulo}</span></button>)}</div>}
        </section>
      </Dialog>}
    </Dialog>
  )
}

export function ProfilePoster({ title, url }: { title: string; url: string | null }) {
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="public-profile-poster-fallback" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>
}
