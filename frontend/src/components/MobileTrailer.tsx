import { useEffect, useRef, useState } from 'react'
import { loadYouTube, type YouTubePlayer } from '../lib/youtube'

export function MobileTrailer({ id, title, cover, fallback, audio = false }: {
  id: string
  title: string
  cover?: string | null
  fallback?: string | null
  audio?: boolean
}) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle')
  const [started, setStarted] = useState(0)
  const [muted, setMuted] = useState(audio)
  const [failedImages, setFailedImages] = useState<string[]>([])
  const host = useRef<HTMLDivElement>(null)
  const playerViewport = useRef<HTMLDivElement>(null)
  const expandTrigger = useRef<HTMLButtonElement>(null)
  const closeExpanded = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const instance = useRef<YouTubePlayer | null>(null)
  const preview = [cover, fallback].find((image) => image && !failedImages.includes(image))

  useEffect(() => {
    if (!started || !host.current) return
    let active = true
    let failed = false
    const container = host.current
    const frame = document.createElement('div')
    container.replaceChildren(frame)
    const timer = window.setTimeout(fail, 15000)
    function fail() {
      if (!active || failed) return
      failed = true
      clearTimeout(timer)
      instance.current?.destroy()
      instance.current = null
      setStatus('error')
    }
    void loadYouTube().then(({ Player }) => {
      if (!active || failed) return
      instance.current = new Player(frame, {
        host: 'https://www.youtube-nocookie.com',
        videoId: id,
        playerVars: { rel: 0, controls: 1, playsinline: 1 },
        events: {
          onReady: ({ target }) => {
            if (!active || failed) return
            clearTimeout(timer)
            const iframe = target.getIframe()
            iframe.title = `Trailer de ${title}`
            iframe.allowFullscreen = true
            if (audio) target.mute()
            target.playVideo()
            setStatus('playing')
          },
          onStateChange: () => undefined,
          onError: fail,
          onAutoplayBlocked: () => { if (active && !failed) setStatus('playing') },
        },
      })
    }).catch(fail)
    return () => {
      active = false
      clearTimeout(timer)
      instance.current?.destroy()
      instance.current = null
      container.replaceChildren()
    }
  }, [audio, id, started, title])

  function play() {
    setStatus('loading')
    setMuted(audio)
    setStarted((value) => value + 1)
  }

  async function enterFullscreen() {
    const viewport = playerViewport.current
    if (!viewport) return
    if (document.fullscreenEnabled && viewport.requestFullscreen) {
      try {
        await viewport.requestFullscreen()
        return
      } catch {
        // Some browsers permit fullscreen for video elements only.
      }
    }
    setExpanded(true)
    requestAnimationFrame(() => closeExpanded.current?.focus({ preventScroll: true }))
  }

  function collapseVideo() {
    setExpanded(false)
    expandTrigger.current?.focus({ preventScroll: true })
  }

  function toggleAudio() {
    if (!instance.current) return
    if (muted) instance.current.unMute()
    else instance.current.mute()
    setMuted(!muted)
  }

  return (
    <section className="mobile-film-trailer" aria-label="Trailer oficial">
      <div className="mobile-film-trailer-preview" ref={playerViewport}
        data-playing={status === 'playing'} data-expanded={expanded}
        onKeyDown={(event) => {
          if (expanded && event.key === 'Escape') {
            event.preventDefault()
            collapseVideo()
          }
        }}>
        {expanded && <button type="button" className="mobile-trailer-collapse" ref={closeExpanded}
          onClick={collapseVideo}>Sair da tela ampliada</button>}
        {status !== 'playing' && preview && <img src={preview} alt="" referrerPolicy="no-referrer"
          onError={() => setFailedImages((images) => [...images, preview])} />}
        <div className="mobile-film-trailer-video" ref={host} inert={status !== 'playing'} />
        {status !== 'playing' && <div className="mobile-film-trailer-controls">
          <strong>Trailer oficial</strong>
          {status === 'loading' ? <span role="status">Carregando trailer…</span> : status === 'error' ? (
            <div>
              <p role="status">Trailer indisponível</p>
              <button type="button" className="button" onClick={play}>Tentar novamente</button>
            </div>
          ) : <button type="button" className="button" onClick={play}>▶ Reproduzir trailer</button>}
        </div>}
      </div>
      {status === 'playing' && (
        <button type="button" className="button mobile-trailer-fullscreen" ref={expandTrigger}
          onClick={() => void enterFullscreen()}>
          {document.fullscreenEnabled ? 'Tela cheia' : 'Ampliar vídeo'}
        </button>
      )}
      <a className="button" href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">Abrir no YouTube ↗</a>
      {audio && <button type="button" className="button" disabled={status !== 'playing'} onClick={toggleAudio}>
        {muted ? 'Ativar som' : 'Silenciar trailer'}
      </button>}
    </section>
  )
}
