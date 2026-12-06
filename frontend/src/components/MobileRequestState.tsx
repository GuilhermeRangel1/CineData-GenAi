import { Icon } from './Icon'

export function MobileRequestState({ text, title, onRetry }: {
  text: string
  title?: string
  onRetry?: () => void
}) {
  if (onRetry) return (
    <div className="mobile-request-error" role="alert">
      <span className="mobile-request-error-icon"><Icon name="close" /></span>
      <h3>{title}</h3>
      <p>{text}</p>
      <button className="button button-light" onClick={onRetry}>Tentar novamente</button>
    </div>
  )

  return (
    <div className="mobile-request-loading" role="status">
      <div aria-hidden="true" className="mobile-request-skeleton">
        <span className="skeleton" />
        <span className="skeleton" />
        <div>
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      </div>
      <p>{text}</p>
    </div>
  )
}
