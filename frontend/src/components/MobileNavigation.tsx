import type { ReactNode } from 'react'
import brandSymbol from '../assets/mobile/brand.svg'
import arrowLeft from '../assets/mobile/arrow-left.svg'
import chevronRight from '../assets/mobile/chevron-right.svg'
import './MobileNavigation.css'

const tabs = [
  ['home', 'Início', 'house'],
  ['catalog', 'Catálogo', 'clapperboard'],
  ['chatbot', 'Chatbot', 'sparkles'],
  ['lists', 'Listas', 'bookmark'],
  ['more', 'Mais', 'menu'],
] as const

export type MobileTab = typeof tabs[number][0]

export function MobileGlyph({ name }: { name: 'house' | 'clapperboard' | 'sparkles' | 'bookmark' | 'menu' | 'search' | 'user' }) {
  return <span className={`mobile-glyph mobile-glyph--${name}`} aria-hidden="true" />
}

export function MobileNavigation({ active, onSelect }: { active: MobileTab, onSelect: (tab: MobileTab) => void }) {
  return (
    <nav className="mobile-tabs" aria-label="Navegação mobile">
      {tabs.map(([tab, label, icon]) => (
        <button key={tab} type="button" aria-current={active === tab ? 'page' : undefined} onClick={() => onSelect(tab)}>
          <MobileGlyph name={icon} />
          {label}
        </button>
      ))}
    </nav>
  )
}

export function MobileHeader({ title, onBack, onHome, onSearch, onAccount }: {
  title?: string, onBack: () => void, onHome: () => void, onSearch: () => void, onAccount: () => void
}) {
  return title ? (
    <header className="mobile-header mobile-header--title">
      <button className="mobile-header-action" type="button" aria-label="Voltar" onClick={onBack}><img src={arrowLeft} width={21} height={21} alt="" /></button>
      <span>{title}</span>
    </header>
  ) : (
    <header className="mobile-header">
      <button className="mobile-brand" type="button" aria-label="CineData, início" onClick={onHome}>
        <span className="mobile-brand-symbol"><img src={brandSymbol} alt="" /></span><span>CINEDATA</span>
      </button>
      <button className="mobile-header-action" type="button" aria-label="Encontrar um filme" onClick={onSearch}><MobileGlyph name="search" /></button>
      <button className="mobile-header-action" type="button" aria-label="Minha conta" onClick={onAccount}><MobileGlyph name="user" /></button>
    </header>
  )
}

export function MobileMenuItem({ label, description, onClick, icon }: {
  label: string, description: string, onClick: () => void, icon?: ReactNode
}) {
  return (
    <button className="mobile-menu-item" type="button" onClick={onClick}>
      <span><strong>{label}</strong><span>{description}</span></span>
      {icon ?? <img src={chevronRight} width={19} height={19} alt="" />}
    </button>
  )
}
