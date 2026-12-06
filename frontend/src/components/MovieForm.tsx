import { useRef, useState, type FormEvent } from 'react'
import { atualizarFilme, buscarFilmesTmdb, criarFilme, obterFilmeTmdb } from '../api/client'
import { useCatalogMobile } from '../hooks/useCatalogMobile'
import { MobileRequestState } from './MobileRequestState'
import backArrow from '../assets/mobile/arrow-left.svg'
import { useMutation } from '../hooks/useMutation'
import {
  createPayload,
  movieFields,
  updatePayload,
  validateMovie,
  type MovieFields,
} from '../lib/movieForm'
import type { FilmeDetalhe, TmdbImportacao, TmdbResultado } from '../types/api'

const mediaFields = new Set(['data_lancamento', 'url_poster', 'url_backdrop', 'url_trailer'])

export function MovieForm({
  movie,
  onSaved,
  onCancel,
  onBusyChange,
}: {
  movie?: FilmeDetalhe
  onSaved: (movie: FilmeDetalhe) => void
  onCancel: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const mobile = useCatalogMobile()
  const [media, setMedia] = useState(false)
  const [fields, setFields] = useState(() => movieFields(movie))
  const [errors, setErrors] = useState<Partial<Record<keyof MovieFields, string>>>({})
  const [notice, setNotice] = useState('')
  const [tmdbOpen, setTmdbOpen] = useState(false)
  const [tmdbQuery, setTmdbQuery] = useState('')
  const [tmdbResults, setTmdbResults] = useState<TmdbResultado[]>([])
  const [tmdbError, setTmdbError] = useState('')
  const [tmdbLoading, setTmdbLoading] = useState(false)
  const [tmdbSearched, setTmdbSearched] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const tmdbFields = useRef<Set<keyof MovieFields>>(new Set())
  const { pending, error, run } = useMutation(onBusyChange)
  function submit(event: FormEvent) {
    event.preventDefault()
    const invalid = validateMovie(fields, movie)
    setErrors(invalid)
    setNotice('')
    const first = Object.keys(invalid)[0]
    if (first) {
      const focusError = () => form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      if (mobile && media !== mediaFields.has(first)) {
        setMedia(mediaFields.has(first))
        requestAnimationFrame(focusError)
      } else focusError()
      return
    }
    if (movie) {
      const changes = updatePayload(fields, movie)
      if (!Object.keys(changes).length) {
        setNotice('Nenhuma alteração para salvar.')
        return
      }
      void run(() => atualizarFilme(movie.id, changes), onSaved)
    } else void run(() => criarFilme(createPayload(fields)), onSaved)
  }
  function changeMobileStep() {
    setMedia((shown) => !shown)
    requestAnimationFrame(() => heading.current?.focus())
  }
  function input(key: keyof MovieFields) {
    return {
      id: `movie-${key}`,
      name: key,
      value: fields[key],
      'aria-labelledby': `label-${key}`,
      'aria-invalid': Boolean(errors[key]),
      'aria-describedby': errors[key] ? `error-${key}` : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setFields({ ...fields, [key]: event.target.value })
        tmdbFields.current.delete(key)
      },
    }
  }
  const message = (key: keyof MovieFields) =>
    errors[key] && (
      <span className="field-error" id={`error-${key}`}>
        {errors[key]}
      </span>
    )
  async function searchTmdb() {
    if (tmdbQuery.trim().length < 2) {
      setTmdbError('Digite ao menos 2 letras para pesquisar no TMDB.')
      return
    }
    setTmdbLoading(true)
    setTmdbError('')
    setTmdbSearched(true)
    try {
      setTmdbResults(await buscarFilmesTmdb(tmdbQuery.trim()))
    } catch (error) {
      setTmdbResults([])
      setTmdbError(error instanceof Error ? error.message : 'Não foi possível consultar o TMDB.')
    } finally {
      setTmdbLoading(false)
    }
  }
  async function importFromTmdb(id: number) {
    setTmdbLoading(true)
    setTmdbError('')
    try {
      const data = await obterFilmeTmdb(id)
      setFields((current) => {
        const next = aplicarDadosTmdb(current, data, tmdbFields.current)
        tmdbFields.current = next.camposTmdb
        return next.campos
      })
      setNotice('Dados do TMDB preenchidos. Alterações manuais são preservadas.')
      setTmdbOpen(false)
    } catch (error) {
      setTmdbError(error instanceof Error ? error.message : 'Não foi possível obter os dados do TMDB.')
    } finally {
      setTmdbLoading(false)
    }
  }
  const mobileTmdb = mobile && tmdbOpen
  const tmdbStage = tmdbError ? 'Erro' : tmdbLoading ? 'Buscando' : tmdbSearched ? 'Resultados' : 'Busca'
  return (
    <div className={`editor-body movie-editor${mobile && media ? ' movie-editor--media' : ''}${mobileTmdb ? ' movie-editor--tmdb' : ''}`}>
      {mobile && <div className="movie-editor-mobile-header">
        <button className="button" type="button" aria-label="Voltar" disabled={pending}
          onClick={mobileTmdb ? () => setTmdbOpen(false) : media ? changeMobileStep : onCancel}><img width={21} height={21} src={backArrow} alt="" /></button>
        <span>{mobileTmdb ? `TMDB · ${tmdbStage}` : 'Formulário de filme'}</span>
      </div>}
      <p className="eyebrow">SEU CATÁLOGO, SUAS HISTÓRIAS</p>
      <h2 ref={heading} tabIndex={mobile ? -1 : undefined}>
        {mobileTmdb ? 'Buscar no TMDB' : movie ? 'Editar filme' : 'Adicionar filme'}{mobile && media && !mobileTmdb && ' · Mídia'}
      </h2>
      {mobile && <p className="muted">{mobileTmdb ? 'Importe dados para o formulário do filme.' : media ? 'Mídia e trailer' : 'Dados da ficha do catálogo.'}</p>}
      <p className="muted movie-editor-desktop">
        {movie
          ? 'Ajuste os detalhes desta história.'
          : 'Abra espaço para a próxima grande história.'}{' '}
        Campos com * são obrigatórios.
      </p>
      <section className="tmdb-import" aria-label="Preencher dados pelo TMDB">
        <button
          type="button"
          className="button button-outline"
          aria-expanded={tmdbOpen}
          onClick={() => setTmdbOpen((value) => !value)}
        >
          {mobile ? 'Buscar no TMDB' : 'Buscar dados no TMDB'}
        </button>
        {tmdbOpen && (
          <div className="tmdb-import__search">
            <label htmlFor="tmdb-search">{mobile ? 'Título da busca' : 'Título no TMDB'}</label>
            <div>
              <input
                id="tmdb-search"
                value={tmdbQuery}
                maxLength={100}
                onChange={(event) => setTmdbQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void searchTmdb()
                  }
                }}
                placeholder="Ex.: O Castelo Animado"
              />
              <button type="button" className="button button-light" disabled={tmdbLoading} onClick={() => void searchTmdb()}>
                {tmdbLoading ? 'Buscando…' : 'Buscar'}
              </button>
            </div>
            <p>Uma nova escolha atualiza os dados importados; alterações manuais são preservadas.</p>
            {tmdbError && (mobile ? <MobileRequestState title="Fonte externa indisponível"
              text={tmdbError} onRetry={() => void searchTmdb()} /> :
              <p className="form-error" role="alert">{tmdbError}</p>)}
            {mobile && tmdbError && <button type="button" className="button button-outline"
              onClick={() => setTmdbOpen(false)}>Preencher manualmente</button>}
            {tmdbSearched && !tmdbLoading && !tmdbError && tmdbResults.length === 0 &&
              <p role="status">Nenhum filme encontrado no TMDB.</p>}
            <div className="tmdb-import__results">
              {tmdbResults.map((result) => (
                <button key={result.id} type="button" disabled={tmdbLoading} onClick={() => void importFromTmdb(result.id)}>
                  {result.url_poster ? <img src={result.url_poster} alt="" /> : <span className="tmdb-import__poster" />}
                  <span>
                    <strong>{result.titulo}</strong>
                    {result.titulo_original && result.titulo_original !== result.titulo &&
                      <small>{result.titulo_original}</small>}
                    {result.ano_lancamento && <small>{result.ano_lancamento}</small>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
      <form
        ref={form}
        onSubmit={submit}
        noValidate
        aria-label={movie ? 'Editar filme' : 'Adicionar filme'}
      >
        <fieldset disabled={pending} className="form-grid">
          <label className="full-field">
            <span id="label-titulo">Título *</span>
            <input {...input('titulo')} maxLength={500} placeholder={mobile ? 'Ex.: Arrival' : undefined} autoFocus data-initial-focus required />
            {message('titulo')}
          </label>
          <label>
            <span id="label-diretor">Diretor{!movie && ' *'}</span>
            <input {...input('diretor')} maxLength={255} placeholder={mobile ? 'Nome da pessoa responsável' : undefined} required={!movie} />
            {message('diretor')}
          </label>
          <label>
            <span id="label-ano_lancamento">Ano de lançamento</span>
            <input
              {...input('ano_lancamento')}
              inputMode="numeric"
              maxLength={4}
              placeholder="Ex.: 2004"
            />
            {message('ano_lancamento')}
          </label>
          {movie && movie.pessoas.filter((person) => person.papel === 'Diretor').length > 1 && (
            <p className="field-hint full-field">
              Este filme possui vários diretores. Alterar o campo Diretor substitui todos eles pelo
              nome informado; sem alteração, todos são preservados.
            </p>
          )}
          <label className="full-field">
            <span id="label-generos">Gêneros{!movie && ' *'}</span>
            <input
              {...input('generos')}
              placeholder="Ex.: Animation, Adventure"
              aria-describedby={errors.generos ? 'error-generos genre-hint' : 'genre-hint'}
            />
            {message('generos')}
            <span id="genre-hint" className="field-hint">
              Separe por vírgulas. Para aparecer nas coleções, use Animation ou Adventure, como na
              base original.
            </span>
          </label>
          <label className="full-field">
            <span id="label-sinopse">Sinopse</span>
            <textarea
              {...input('sinopse')}
              rows={4}
              maxLength={4000}
              placeholder={mobile ? 'Resumo do filme' : 'O que torna esse filme uma história que fica?'}
            />
            {message('sinopse')}
          </label>
          <label className="full-field movie-media-field">
            <span id="label-data_lancamento">Data de lançamento</span>
            <input {...input('data_lancamento')} type="date" min="1888-01-01" max="2100-12-31" />
            {message('data_lancamento')}
          </label>
          <label className="full-field movie-media-field">
            <span id="label-url_poster">{mobile ? 'Pôster' : 'Link do pôster'}</span>
            <input {...input('url_poster')} type="url" maxLength={2048} placeholder={mobile ? 'URL da imagem' : 'https://…'} />
            {message('url_poster')}
          </label>
          <label className="full-field movie-media-field">
            <span id="label-url_backdrop">{mobile ? 'Imagem de fundo' : 'Link da imagem de fundo'}</span>
            <input {...input('url_backdrop')} type="url" maxLength={2048} placeholder={mobile ? 'URL do backdrop' : 'https://…'} />
            {message('url_backdrop')}
          </label>
          <label className="full-field movie-media-field">
            <span id="label-url_trailer">{mobile ? 'Trailer' : 'Link do trailer no YouTube'}</span>
            <input {...input('url_trailer')} type="url" maxLength={2048} placeholder={mobile ? 'Link do trailer no YouTube' : 'https://www.youtube.com/watch?v=…'} />
            {message('url_trailer')}
            <span className="field-hint">Opcional. Somente links HTTPS do YouTube são aceitos.</span>
          </label>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <div className="form-actions">
          <button
            type="button"
            className="button button-outline movie-editor-step"
            onClick={mobile ? changeMobileStep : onCancel}
            disabled={pending}
          >
            {mobile ? media ? 'Voltar aos dados' : 'Mídia e trailer' : 'Cancelar'}
          </button>
          <button className="button button-light" disabled={pending}>
            {pending ? 'Salvando…' : movie ? 'Salvar alterações' : 'Cadastrar filme'}
          </button>
        </div>
      </form>
    </div>
  )
}

function aplicarDadosTmdb(
  fields: MovieFields,
  dados: TmdbImportacao,
  camposTmdb: Set<keyof MovieFields>,
): { campos: MovieFields; camposTmdb: Set<keyof MovieFields> } {
  const valores: Partial<MovieFields> = {
    titulo: dados.titulo ?? '',
    diretor: dados.diretor ?? '',
    generos: dados.generos.join(', '),
    sinopse: dados.sinopse ?? '',
    ano_lancamento: dados.ano_lancamento?.toString() ?? '',
    data_lancamento: dados.data_lancamento ?? '',
    url_poster: dados.url_poster ?? '',
    url_backdrop: dados.url_backdrop ?? '',
    url_trailer: dados.url_trailer ?? '',
  }
  const proximosCamposTmdb = new Set(camposTmdb)
  const campos = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => {
      const field = key as keyof MovieFields
      if (value.trim() && !camposTmdb.has(field)) return [field, value]
      proximosCamposTmdb.add(field)
      return [field, valores[field] ?? '']
    }),
  ) as MovieFields
  return { campos, camposTmdb: proximosCamposTmdb }
}
