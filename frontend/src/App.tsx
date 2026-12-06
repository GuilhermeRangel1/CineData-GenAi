import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Hero } from './components/Hero'
import { Icon } from './components/Icon'
import { MovieDetail } from './components/MovieDetail'
import { MovieShelf } from './components/MovieShelf'
import { Catalog } from './pages/Catalog'
import { Dialog } from './components/Dialog'
import { MovieForm } from './components/MovieForm'
import { AuthForm } from './components/AuthForm'
import { OwnProfile } from './components/OwnProfile'
import { CommunityHub } from './components/CommunityHub'
import { ListHub } from './components/ListHub'
import { FriendshipHub } from './components/FriendshipHub'
import { AnalyticsDashboard } from './components/AnalyticsDashboard'
import { TasteMap } from './components/TasteMap'
import { ChatbotHub } from './components/ChatbotHub'
import { atualizarUsuarioSessao, carregarSessao, SESSION_INVALIDATED_EVENT, type Sessao } from './auth/session'
import { ErroDaApi, obterMapaGostos, obterUsuarioDaSessao, sairDaSessao } from './api/client'
import { useCatalogMobile } from './hooks/useCatalogMobile'
import './App.css'
import './components/MobileCatalog.css'
import './components/MobileData.css'
import './components/MobileSocial.css'
import { MobileGlyph, MobileHeader, MobileMenuItem, MobileNavigation, type MobileTab } from './components/MobileNavigation'

type Page = 'home' | 'lists' | 'friends' | 'communities' | 'analytics' | 'analytics-demo' | 'taste-map' | 'chatbot' | 'catalog' | 'more' | 'mobile-admin'

const mobileTitles: Partial<Record<Page, string>> = {
  friends: 'Amigos',
  communities: 'Comunidades',
  chatbot: 'Chatbot',
  analytics: 'Analytics',
  'analytics-demo': 'Analytics',
  'taste-map': 'Mapa de gostos',
  'mobile-admin': 'Administração',
}

function App() {
  const [requestedPage, setPage] = useState<Page>('home')
  const mobile = useCatalogMobile()
  const page = !mobile && (requestedPage === 'catalog' || requestedPage === 'more' || requestedPage === 'mobile-admin') ? 'home' : requestedPage
  const [chatbotVisitado, setChatbotVisitado] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [genre, setGenre] = useState('')
  const [mobileMovieAction, setMobileMovieAction] = useState<'edit' | 'delete'>()
  const [mobileCommunityAction, setMobileCommunityAction] = useState<'create' | 'edit' | 'delete' | 'moderate'>()
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [revision, setRevision] = useState(0)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [session, setSession] = useState<Sessao | null>(null)
  const [authMode, setAuthMode] = useState<'login' | 'cadastro' | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const refresh = () => setRevision((value) => value + 1)
  const resetSession = useCallback(() => {
    setSession(null)
    setProfileOpen(false)
    setCreating(false)
    setPage((current) => current === 'analytics' || current === 'taste-map' || current === 'mobile-admin' ? 'home' : current)
  }, [])
  useEffect(() => {
    let pending: AbortController | undefined
    function syncSession() {
      const stored = carregarSessao()
      if (!stored) return
      pending?.abort()
      const request = new AbortController()
      pending = request

      const stillCurrent = () => !request.signal.aborted && carregarSessao()?.usuario.id === stored.usuario.id
      void obterUsuarioDaSessao(request.signal).then((usuario) => {
        if (stillCurrent()) setSession(atualizarUsuarioSessao(usuario))
      }).catch((failure: unknown) => {
        const unavailable = failure instanceof TypeError
          || (failure instanceof ErroDaApi && failure.status >= 500)
        if (unavailable && stillCurrent()) setSession(carregarSessao())
      })
    }
    function syncOnReturn() {
      if (document.visibilityState === 'visible') syncSession()
    }

    window.addEventListener(SESSION_INVALIDATED_EVENT, resetSession)
    window.addEventListener('online', syncSession)
    document.addEventListener('visibilitychange', syncOnReturn)
    syncSession()
    return () => {
      pending?.abort()
      window.removeEventListener(SESSION_INVALIDATED_EVENT, resetSession)
      window.removeEventListener('online', syncSession)
      document.removeEventListener('visibilitychange', syncOnReturn)
    }
  }, [resetSession])
  function showHome() {
    setPage('home')
  }
  function showLists() {
    setPage('lists')
  }
  function anteciparMapaGostos() {
    void obterMapaGostos({ limiteNos: 24, vizinhosPorFilme: 3 }).catch(() => undefined)
  }
  function openMobilePage(next: Page) {
    setMobileMovieAction(undefined)
    setMobileCommunityAction(undefined)
    if (next === 'chatbot') setChatbotVisitado(true)
    setPage(next)
    window.scrollTo(0, 0)
  }
  function openMobileAccount() {
    if (session) setProfileOpen(true)
    else setAuthMode('login')
  }
  function openMobileCatalog(action?: 'edit' | 'delete') {
    setGenre('')
    openMobilePage('catalog')
    setMobileMovieAction(action)
  }
  function selectMobileTab(tab: MobileTab) {
    setSelected(null)
    if (tab === 'catalog') openMobileCatalog()
    else openMobilePage(tab)
  }
  function searchMobileCatalog() {
    flushSync(() => openMobileCatalog())
    document.querySelector<HTMLInputElement>('#catalogo input[type="search"]')?.focus()
  }
  function openMobileCommunityAdmin(action: 'create' | 'edit' | 'delete' | 'moderate') {
    openMobilePage('communities')
    setMobileCommunityAction(action)
  }
  const activeTab: MobileTab = page === 'home' || page === 'catalog' || page === 'chatbot' || page === 'lists' ? page : 'more'

  function explore(value: string) {
    setGenre(value)
    setCatalogVersion((version) => version + 1)
    if (mobile) {
      openMobilePage('catalog')
      return
    }
    document.getElementById('catalogo')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    })
  }
  return (
    <div className={`app-shell${page === 'catalog' ? ' mobile-catalog-page' : ''}`}>
      <a className="skip-link" href={page === 'home' ? (mobile ? '#mobile-home' : '#catalogo') : page === 'catalog' ? '#catalogo' : page === 'more' || page === 'mobile-admin' ? '#mobile-menu' : page === 'lists' ? '#minhas-listas' : page === 'friends' ? '#amigos' : page === 'analytics' || page === 'analytics-demo' ? '#analytics' : page === 'taste-map' ? '#mapa-de-gostos' : page === 'chatbot' ? '#chatbot' : '#comunidades'}>
        Pular para o conteúdo
      </a>
      <header className={`topbar ${page !== 'home' ? 'topbar--solid' : ''} ${page === 'chatbot' ? 'topbar--chatbot' : ''}`}>
        <a className="brand" href="#inicio" aria-label="CineData, início" onClick={showHome}>
          <span className="brand-symbol">
            <Icon name="film" />
          </span>
          <span className="brand-name">CINEDATA</span>
        </a>
        <nav className="main-nav" aria-label="Navegação principal">
          <a href="#inicio" onClick={showHome}>Início</a>
          <button type="button" aria-current={page === 'lists' ? 'page' : undefined} onClick={showLists}>Minhas listas</button>
          <button type="button" aria-current={page === 'friends' ? 'page' : undefined} onClick={() => setPage('friends')}>Amigos</button>
          <button type="button" aria-current={page === 'communities' ? 'page' : undefined} onClick={() => setPage('communities')}>Comunidades</button>
          <button type="button" aria-current={page === 'chatbot' ? 'page' : undefined} onClick={() => {
            setChatbotVisitado(true)
            setPage('chatbot')
          }}>Chatbot</button>
          {session && <button type="button" aria-current={page === 'taste-map' ? 'page' : undefined} onPointerEnter={anteciparMapaGostos} onFocus={anteciparMapaGostos} onClick={() => setPage('taste-map')}>Mapa de gostos</button>}
          {session?.usuario.role === 'admin' && <button type="button" aria-current={page === 'analytics' ? 'page' : undefined} onClick={() => setPage('analytics')}>Analytics</button>}
        </nav>
        <a href="#catalogo" className="header-search" onClick={showHome}>
          <Icon name="search" />
          <span>Encontrar um filme</span>
        </a>
        {session ? (
          <div className="account-actions">
            <button className="profile-trigger" onClick={() => setProfileOpen(true)} aria-label="Abrir seu perfil">
              {session.usuario.avatar_url ? <img src={session.usuario.avatar_url} alt="" /> : <span>{session.usuario.nome.slice(0, 1).toUpperCase()}</span>}
              <span>Olá, {session.usuario.nome}</span>
            </button>
            {session.usuario.role === 'admin' && (
              <button
                className="button button-outline add-movie"
                data-dialog-focus-return
                onClick={() => {
                  setNotice('')
                  setCreating(true)
                }}
              >
                + Adicionar filme
              </button>
            )}
            <button
              className="text-button"
              onClick={() => {
                sairDaSessao()
                resetSession()
              }}
            >
              Sair
            </button>
          </div>
        ) : (
          <div className="account-actions">
            <button className="text-button" onClick={() => setAuthMode('login')}>
              Entrar
            </button>
            <button className="button button-outline" onClick={() => setAuthMode('cadastro')}>
              Criar conta
            </button>
          </div>
        )}
      </header>
      {page !== 'chatbot' && <MobileHeader
        title={mobileTitles[page]}
        onBack={() => openMobilePage(page === 'analytics' || page === 'analytics-demo' || mobileCommunityAction ? 'mobile-admin' : 'more')}
        onHome={() => openMobilePage('home')}
        onSearch={searchMobileCatalog}
        onAccount={openMobileAccount}
      />}
      {page === 'home' || page === 'catalog' ? (
        <main id={page === 'home' && mobile ? 'mobile-home' : undefined} tabIndex={mobile ? -1 : undefined}>
          {page === 'home' && <div className="mobile-home-content">
            {!session && <div className="mobile-only mobile-home-account">
              <MobileMenuItem label="Entre para personalizar" description="Crie listas e avalie filmes."
                onClick={openMobileAccount} icon={<MobileGlyph name="user" />} />
            </div>}
            {session?.usuario.role === 'admin' && <div className="mobile-only mobile-home-account">
              <MobileMenuItem label="Área administrativa" description="Filmes, comunidades e indicadores."
                onClick={() => openMobilePage('mobile-admin')} />
            </div>}
            {session && session.usuario.role !== 'admin' && <div className="mobile-only mobile-home-greeting">
              <strong>Sua próxima sessão</strong><span>Olá, {session.usuario.nome}</span>
            </div>}
            <Hero onExplore={() => explore('Animation')} paused={creating || selected !== null} />
            <div className="content-wrap">
              <div className="collection-intro" id="colecoes">
                <p className="eyebrow">HISTÓRIAS PARA TODOS OS OLHARES</p>
                <span>Explore o catálogo, um universo de cada vez.</span>
              </div>
              <MovieShelf
                title="A imaginação ganha vida."
                subtitle="Animações para ir além do mundo lá fora."
                genre="Animation"
                revision={revision}
                onOpen={setSelected}
                onExplore={explore}
              />
              <MovieShelf
                title="Fora da sua zona de conforto."
                subtitle="Futuros distantes, encontros cósmicos e novas fronteiras."
                genre="Science Fiction"
                revision={revision}
                onOpen={setSelected}
                onExplore={explore}
              />
            </div>
          </div>}
          {(page === 'catalog' || !mobile) && <div className="content-wrap mobile-catalog-content">
            <Catalog
              key={catalogVersion}
              revision={revision}
              genre={genre}
              onGenre={setGenre}
              onOpen={setSelected}
            />
          </div>}
        </main>
      ) : page === 'more' || page === 'mobile-admin' ? (
        <main className="mobile-only mobile-menu" id="mobile-menu" tabIndex={-1}>
          {page === 'more' ? <>
            <h1>Mais</h1>
            <p>Acesse sua rede, suas preferências e sua conta.</p>
            <MobileMenuItem label="Meu perfil" description="Avaliações, listas e atividade." onClick={openMobileAccount} />
            <MobileMenuItem label="Amigos" description="Encontre pessoas e veja seus pedidos." onClick={() => openMobilePage('friends')} />
            <MobileMenuItem label="Comunidades" description="Converse com quem gosta de cinema." onClick={() => openMobilePage('communities')} />
            <MobileMenuItem label="Mapa de gostos" description="Descubra conexões entre seus filmes." onClick={() => session ? openMobilePage('taste-map') : setAuthMode('login')} />
            <MobileMenuItem label="Administração" description="Área restrita para administradores." onClick={() => openMobilePage('mobile-admin')} />
            {session && <MobileMenuItem label="Sair" description="Encerrar sua sessão." onClick={() => { sairDaSessao(); resetSession(); openMobilePage('home') }} />}
          </> : <>
            <h1>Administração</h1>
            {session?.usuario.role === 'admin' ? <>
              <MobileMenuItem label="Adicionar filme" description="Crie uma ficha no catálogo." onClick={() => { setNotice(''); setCreating(true) }} />
              <MobileMenuItem label="Editar filme" description="Atualize registro e mídia." onClick={() => openMobileCatalog('edit')} />
              <MobileMenuItem label="Excluir filme" description="Abra uma confirmação de exclusão." onClick={() => openMobileCatalog('delete')} />
              <MobileMenuItem label="Criar comunidade" description="Gerencie grupos e conversas." onClick={() => openMobileCommunityAdmin('create')} />
              <MobileMenuItem label="Editar comunidade" description="Atualize nome e descrição." onClick={() => openMobileCommunityAdmin('edit')} />
              <MobileMenuItem label="Excluir comunidade" description="Abra uma confirmação de exclusão." onClick={() => openMobileCommunityAdmin('delete')} />
              <MobileMenuItem label="Moderação" description="Revise conteúdo da comunidade." onClick={() => openMobileCommunityAdmin('moderate')} />
              <MobileMenuItem label="Analytics" description="Acompanhe a plataforma." onClick={() => openMobilePage('analytics')} />
            </> : <p>Área restrita para administradores.</p>}
            <MobileMenuItem label="Analytics de demonstração" description="Veja um exemplo do painel." onClick={() => openMobilePage('analytics-demo')} />
          </>}
        </main>
      ) : page === 'lists' ? (
        <ListHub
          key={session?.usuario.id ?? 'guest'}
          usuario={session?.usuario ?? null}
          onLoginRequested={() => setAuthMode('login')}
          onOpenMovie={setSelected}
        />
      ) : page === 'friends' ? (
        <FriendshipHub
          key={session?.usuario.id ?? 'guest'}
          usuario={session?.usuario ?? null}
          onLoginRequested={() => setAuthMode('login')}
          onOpenMovie={setSelected}
        />
      ) : page === 'chatbot' ? null : page === 'analytics' || page === 'analytics-demo' ? (
        <AnalyticsDashboard key={page} onOpenMovie={setSelected} isAdmin={session?.usuario.role === 'admin'} demo={page === 'analytics-demo'} />
      ) : page === 'taste-map' ? (
        <TasteMap onOpenMovie={setSelected} revision={revision} />
      ) : (
        <main id="comunidades">
          <CommunityHub
            key={mobile ? mobileCommunityAction ?? 'browse' : 'browse'}
            adminAction={mobile ? mobileCommunityAction : undefined}
            usuario={session?.usuario ?? null}
            onBusyChange={setBusy}
            onLoginRequested={() => setAuthMode('login')}
            onOpenMovie={setSelected}
          />
        </main>
      )}
      {chatbotVisitado && (
        <div hidden={page !== 'chatbot'}>
          <ChatbotHub key={session?.usuario.id ?? 'visitante'} isAdmin={session?.usuario.role === 'admin'}
            isAuthenticated={Boolean(session)} visible={page === 'chatbot'}
            onOpenAnalytics={() => openMobilePage(session?.usuario.role === 'admin' ? 'analytics' : 'analytics-demo')} />
        </div>
      )}
      <MobileNavigation active={activeTab} onSelect={selectMobileTab} />
      <footer className="footer">
        <a className="footer-brand" href="#inicio" onClick={showHome}>
          CINEDATA
        </a>
        <p>Histórias que ficam. Olhares que se encontram.</p>
        {page === 'home' ? (
          <details>
            <summary>Créditos do destaque</summary>
            <p>
              Spider-Man: Across the Spider-Verse © 2023 Sony Pictures Animation.{' '}
              <a href="https://www.youtube.com/watch?v=shW9i6k8cB0" target="_blank" rel="noreferrer">
                Trailer: Sony Pictures
              </a>
              . Projeto acadêmico, sem afiliação aos estúdios.
            </p>
          </details>
        ) : (
          <span className="community-footer-note">Cinema é experiência coletiva.</span>
        )}
        <div className="tmdb-attribution">
          <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
            <img
              src="https://www.themoviedb.org/assets/2/v4/logos/stacked-green.svg"
              alt="The Movie Database (TMDB)"
              loading="lazy"
            />
          </a>
          <span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
        </div>
      </footer>
      {notice && (
        <div className="app-notice" role="status">
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Dispensar mensagem"
            onClick={() => setNotice('')}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {creating && (
        <Dialog
          title="Adicionar filme"
          className="editor-dialog"
          busy={busy}
          onClose={() => setCreating(false)}
        >
          <MovieForm
            onBusyChange={setBusy}
            onCancel={() => setCreating(false)}
            onSaved={(movie) => {
              setCreating(false)
              setNotice('Filme cadastrado com sucesso.')
              refresh()
              setSelected(movie.id)
            }}
          />
        </Dialog>
      )}
      {authMode && (
        <Dialog
          title={authMode === 'cadastro' ? 'Criar conta' : 'Entrar'}
          className="editor-dialog"
          busy={busy}
          onClose={() => setAuthMode(null)}
        >
          <AuthForm
            onSwitchMode={() => setAuthMode(authMode === 'cadastro' ? 'login' : 'cadastro')}
            mode={authMode}
            onBusyChange={setBusy}
            onExploreAdmin={() => {
              setAuthMode(null)
              setPage('analytics-demo')
              window.scrollTo(0, 0)
            }}
            onAuthenticated={(newSession) => {
              setSession(newSession)
              setAuthMode(null)
            }}
          />
        </Dialog>
      )}
      {profileOpen && session && (
        <OwnProfile
            user={session.usuario}
            busy={busy}
            onBusyChange={setBusy}
            onClose={() => setProfileOpen(false)}
            onOpenLists={() => { setProfileOpen(false); openMobilePage('lists') }}
            onOpenMovie={setSelected}
            onSaved={(user) => {
              const updated = atualizarUsuarioSessao(user)
              if (updated) setSession(updated)
            }}
          />
      )}
      {selected && (
        <MovieDetail
          mobileNavigation={<MobileNavigation active={activeTab} onSelect={selectMobileTab} />}
          initialMode={mobile && page === 'catalog' ? mobileMovieAction : undefined}
          key={`${selected}-${session?.usuario.id ?? 'guest'}`}
          id={selected}
          onClose={() => setSelected(null)}
          onChanged={refresh}
          onDeleted={() => {
            refresh()
            setNotice('Filme e avaliações excluídos.')
            document.querySelector<HTMLElement>('.add-movie')?.focus()
          }}
          usuario={session?.usuario ?? null}
          onLoginRequested={() => setAuthMode('login')}
          onOpenLists={() => {
            setSelected(null)
            setPage('lists')
          }}
        />
      )}
    </div>
  )
}

export default App
