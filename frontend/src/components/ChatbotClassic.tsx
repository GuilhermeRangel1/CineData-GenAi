import { useEffect, useState, type ReactNode } from 'react'
import { ChatbotRobot } from './ChatbotRobot'
import './ChatbotClassic.css'

export function ChatbotClassicHeader() {
  return (
    <header className="chatbot-header">
      <div className="chatbot-header-copy">
        <p className="eyebrow chatbot-eyebrow"><span className="red-line" />Boas conversas começam com cinema</p>
        <h1>Chatbot</h1>
      </div>
    </header>
  )
}

export function ChatbotClassicCompanion({
  temporary,
  loading,
  children,
}: {
  temporary: boolean
  loading: boolean
  children: ReactNode
}) {
  const [waving, setWaving] = useState(false)

  useEffect(() => {
    if (!waving) return
    const timer = window.setTimeout(() => setWaving(false), 3000)
    return () => window.clearTimeout(timer)
  }, [waving])

  return (
    <aside className="chatbot-companion" aria-label="Companheiro de cinema">
      <div className="chatbot-robot-scene">
        <div className="chatbot-orbit chatbot-orbit--one" aria-hidden="true" />
        <div className="chatbot-orbit chatbot-orbit--two" aria-hidden="true" />
        <span className="chatbot-star chatbot-star--one" aria-hidden="true">+</span>
        <span className="chatbot-star chatbot-star--two" aria-hidden="true">✦</span>
        <span className="chatbot-star chatbot-star--three" aria-hidden="true">·</span>
        <button
          className="chatbot-robot-button"
          type="button"
          aria-label="Acenar para o robô"
          disabled={loading || waving}
          onClick={() => setWaving(true)}
        >
          <ChatbotRobot mood={loading ? 'thinking' : waving ? 'waving' : 'idle'} incognito={temporary} />
        </button>
      </div>
      {children}
    </aside>
  )
}
