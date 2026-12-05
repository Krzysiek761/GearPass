import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog, Icon, Wordmark } from './Controls'
import { productImage } from './equipmentVisual'
import { useCatalog } from './useCatalog'
import type { Equipment } from './useCatalog'
import './App.css'

type Modal =
  | { type: 'add' | 'help' | 'access' | 'reset' }
  | { type: 'detail' | 'edit' | 'delete'; id: number }
const available = 'Dostępny'
const borrowed = 'Wypożyczony'
const fold = (text: string) =>
  text
    .toLocaleLowerCase('pl')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('ł', 'l')
const itemCount = (n: number) =>
  n +
  (n === 1
    ? ' pozycja'
    : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)
      ? ' pozycje'
      : ' pozycji')

function ProductArt({ item }: { item: Equipment }) {
  const img = productImage(item.name)
  return img ? (
    <img className="product-art" src={img} alt="" decoding="async" />
  ) : (
    <span className="generic-art">
      <Icon name="box" size={76} />
    </span>
  )
}
function Status({ value }: { value: string }) {
  return (
    <span className={'status ' + (value === available ? 'available' : '')}>
      <i />
      {value}
    </span>
  )
}

function App() {
  const catalog = useCatalog()
  const { items, mode, busy } = catalog
  const demo = mode === 'demo'
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [modal, setModal] = useState<Modal | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const section = useRef<HTMLElement>(null)
  const selected =
    modal && 'id' in modal
      ? items.find((row) => row.id === modal.id)
      : undefined
  const categories = [...new Set(items.map((item) => item.category))].sort(
    (a, b) => a.localeCompare(b, 'pl'),
  )
  const filtered = items.filter(
    (item) =>
      (!category || category === item.category) &&
      (!onlyAvailable || item.status === available) &&
      fold(item.name + ' ' + item.category).includes(fold(query.trim())),
  )
  const canWrite = demo || catalog.liveState === 'ready'
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 5500)
    return () => window.clearTimeout(timer)
  }, [notice])
  function show(next: Modal | null) {
    setError('')
    setModal(next)
  }
  function clearFilters() {
    setQuery('')
    setCategory('')
    setOnlyAvailable(false)
  }
  function goCatalog() {
    section.current?.scrollIntoView({ block: 'start' })
    section.current?.focus({ preventScroll: true })
  }
  async function action(
    run: () => Promise<void>,
    success: string,
    close = true,
  ) {
    setError('')
    setNotice('')
    try {
      await run()
      if (close) setModal(null)
      setNotice(success)
      return true
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Operacja nie powiodła się. Spróbuj ponownie.',
      )
      return false
    }
  }
  function changeStatus(item: Equipment) {
    const isReturn = item.status === borrowed
    if (!isReturn && item.status !== available) return
    void action(
      () =>
        catalog.update(item.id, {
          ...item,
          status: isReturn ? available : borrowed,
        }),
      (isReturn ? 'Zwrócono: ' : 'Wypożyczono: ') + item.name,
    )
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const group = String(form.get('category') ?? '').trim()
    if (name.length < 2 || !group) {
      setError('Wpisz nazwę sprzętu (co najmniej 2 znaki) i kategorię.')
      return
    }
    const row = { name, category: group, status: selected?.status ?? available }
    void action(
      () => (selected ? catalog.update(selected.id, row) : catalog.create(row)),
      selected ? 'Zapisano zmiany sprzętu.' : 'Dodano: ' + name,
    ).then((saved) => {
      if (saved) clearFilters()
    })
  }

  return (
    <>
      <a className="skip" href="#katalog">
        Przejdź do katalogu
      </a>
      <header className="top">
        <div className="frame nav">
          <a
            className="home"
            href="#start"
            aria-label="GearPass – początek strony"
          >
            <Wordmark />
          </a>
          <nav aria-label="Nawigacja">
            <a href="#katalog">Katalog</a>
            <button type="button" onClick={() => show({ type: 'help' })}>
              Jak to działa?
            </button>
          </nav>
          <button
            className="account"
            disabled={busy}
            onClick={() => show({ type: 'access' })}
          >
            <Icon name="lock" size={15} />
            {demo ? 'Panel opiekuna' : 'Ustawienia opiekuna'}
          </button>
        </div>
      </header>
      <main className="frame" id="start">
        <section className="hero" aria-labelledby="welcome">
          <div className="hero-copy">
            <span className="mode-label">
              <i />
              {demo ? 'Interaktywne demo' : 'Katalog zespołu'}
            </span>
            <h1 id="welcome">
              Wypożyczalnia <br />
              sprzętu<span>.</span>
            </h1>
            <p>
              {demo
                ? 'Wybierz sprzęt i kliknij „Wypożycz”. Możesz też dodawać, zwracać i usuwać pozycje. Zmiany zapisujesz w tej przeglądarce.'
                : 'Zarządzaj dostępnością sprzętu zespołu. Zmiany w tym widoku zapisujesz we wspólnym katalogu.'}
            </p>
            <button className="primary hero-cta" onClick={goCatalog}>
              Przeglądaj sprzęt <Icon name="arrow" size={17} />
            </button>
          </div>
          <div className="hero-art">
            <img src="/equipment/hero.webp" alt="" fetchPriority="high" />
          </div>
        </section>
        <section
          id="katalog"
          className="catalog"
          ref={section}
          tabIndex={-1}
          aria-labelledby="catalog-title"
        >
          <div className="catalog-head">
            <div className="title-group">
              <h2 id="catalog-title">Katalog sprzętu</h2>
              <span className="count">{itemCount(items.length)}</span>
            </div>
            <div className="head-tools">
              <label className="search">
                <Icon name="search" size={17} />
                <input
                  aria-label="Szukaj sprzętu"
                  type="search"
                  placeholder="Szukaj sprzętu"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button
                className="dark"
                disabled={!canWrite || busy}
                onClick={() => show({ type: 'add' })}
              >
                <Icon name="plus" size={17} />
                Dodaj sprzęt
              </button>
            </div>
          </div>
          <div className="filters">
            <div className="chips" aria-label="Filtr kategorii">
              {['', ...categories].map((c) => (
                <button
                  key={c}
                  aria-pressed={category === c}
                  className={category === c ? 'chip active' : 'chip'}
                  onClick={() => setCategory(c)}
                >
                  {c || 'Wszystkie'}
                </button>
              ))}
            </div>
            <div className="filter-extra">
              {!demo && (
                <button
                  className="details"
                  disabled={busy || catalog.liveState === 'loading'}
                  onClick={() => void catalog.reload()}
                >
                  Odśwież katalog
                </button>
              )}
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={onlyAvailable}
                  onChange={(e) => setOnlyAvailable(e.target.checked)}
                />
                <span className="switch" />
                Tylko dostępne
              </label>
            </div>
          </div>
          {!demo && catalog.liveError && (
            <p className="callout" role="alert">
              {catalog.liveError}{' '}
              <button type="button" onClick={() => void catalog.reload()}>
                Spróbuj ponownie
              </button>
            </p>
          )}
          {!demo && catalog.liveState === 'loading' && (
            <p role="status">Ładowanie katalogu zespołu…</p>
          )}
          {demo && catalog.storageWarning && (
            <p className="callout" role="status">
              {catalog.storageWarning}
            </p>
          )}
          {error && !modal && (
            <p className="callout" role="alert">
              {error}
            </p>
          )}
          <div className="grid">
            {filtered.map((item) => (
              <article className="card" key={item.id}>
                <div className="card-visual">
                  <ProductArt item={item} />
                  <Status value={item.status} />
                </div>
                <div className="card-body">
                  <span className="item-category">{item.category}</span>
                  <h3>{item.name}</h3>
                  <div className="card-actions">
                    {(item.status === available ||
                      item.status === borrowed) && (
                      <button
                        className="lend"
                        disabled={busy || !canWrite}
                        onClick={() => changeStatus(item)}
                      >
                        {item.status === borrowed ? 'Zwróć' : 'Wypożycz'}
                        <Icon
                          name={item.status === borrowed ? 'back' : 'arrow'}
                          size={15}
                        />
                      </button>
                    )}
                    <button
                      className="details"
                      aria-label={'Szczegóły: ' + item.name}
                      onClick={() => show({ type: 'detail', id: item.id })}
                    >
                      Szczegóły
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {!filtered.length && (demo || catalog.liveState === 'ready') && (
            <div className="empty">
              <Icon name="search" size={28} />
              <h3>
                {items.length
                  ? 'Brak pasujących pozycji'
                  : 'Katalog jest pusty'}
              </h3>
              <button
                className="secondary"
                onClick={
                  items.length ? clearFilters : () => show({ type: 'add' })
                }
              >
                {items.length ? 'Wyczyść filtry' : 'Dodaj pierwszy sprzęt'}
              </button>
            </div>
          )}
        </section>
      </main>
      <footer className="frame foot">
        <Wordmark />
        <button onClick={() => show({ type: 'help' })}>Pomoc</button>
      </footer>
      <div
        role="status"
        aria-live="polite"
        className={notice ? 'toast' : 'sr-only'}
      >
        {notice && (
          <>
            <Icon name="check" />
            {notice}
          </>
        )}
      </div>
      {modal && (
        <Dialog
          key={modal.type}
          title={
            {
              add: 'Dodaj sprzęt',
              edit: 'Edytuj sprzęt',
              detail: selected?.name ?? 'Szczegóły sprzętu',
              delete: 'Usunąć sprzęt?',
              help: 'Jak korzystać z GearPass?',
              access: 'Panel opiekuna',
              reset: 'Przywrócić demo?',
            }[modal.type]
          }
          onClose={() => show(null)}
          busy={busy}
        >
          {(modal.type === 'add' || (modal.type === 'edit' && selected)) && (
            <form onSubmit={save} className="form">
              <label>
                Nazwa sprzętu
                <input
                  autoFocus
                  name="name"
                  required
                  minLength={2}
                  maxLength={120}
                  defaultValue={selected?.name}
                  placeholder="np. Aparat Fujifilm X-T5"
                />
              </label>
              <label>
                Kategoria
                <input
                  name="category"
                  required
                  maxLength={80}
                  list="groups"
                  defaultValue={selected?.category}
                  placeholder="np. Foto"
                />
                <datalist id="groups">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
              <button className="primary" disabled={busy}>
                {busy
                  ? 'Zapisywanie…'
                  : modal.type === 'add'
                    ? 'Dodaj do katalogu'
                    : 'Zapisz zmiany'}
              </button>
            </form>
          )}
          {modal.type === 'detail' && selected && (
            <>
              <div className="detail-art">
                <ProductArt item={selected} />
              </div>
              <dl>
                <div>
                  <dt>Kategoria</dt>
                  <dd>{selected.category}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <Status value={selected.status} />
                  </dd>
                </div>
              </dl>
              <div className="sheet-actions">
                <button
                  className="secondary"
                  disabled={!canWrite || busy}
                  onClick={() => show({ type: 'edit', id: selected.id })}
                >
                  Edytuj sprzęt
                </button>
                <button
                  className="danger-link"
                  disabled={!canWrite || busy}
                  onClick={() => show({ type: 'delete', id: selected.id })}
                >
                  Usuń sprzęt
                </button>
              </div>
            </>
          )}
          {modal.type === 'delete' && selected && (
            <>
              <p>
                Pozycja „{selected.name}” zostanie usunięta z{' '}
                {demo ? 'Twojego demo' : 'katalogu zespołu'}.
              </p>
              <div className="sheet-actions">
                <button
                  className="secondary"
                  autoFocus
                  disabled={busy}
                  onClick={() => show(null)}
                >
                  Anuluj
                </button>
                <button
                  className="destructive"
                  disabled={busy}
                  onClick={() =>
                    void action(
                      () => catalog.remove(selected.id),
                      'Usunięto: ' + selected.name,
                    )
                  }
                >
                  Usuń z katalogu
                </button>
              </div>
            </>
          )}
          {modal.type === 'help' && (
            <>
              <ol className="help-list">
                <li>
                  <strong>Wypożycz i zwróć.</strong> Na karcie sprzętu wybierz
                  „Wypożycz”. Po zmianie statusu w tym samym miejscu pojawi się
                  „Zwróć”.
                </li>
                <li>
                  <strong>Zarządzaj sprzętem.</strong> „Dodaj sprzęt” tworzy
                  pozycję. W „Szczegółach” możesz ją edytować lub usunąć.
                </li>
                <li>
                  <strong>Wybierz katalog.</strong> Demo działa od razu i
                  zapisuje zmiany w tej przeglądarce. Panel opiekuna służy do
                  pracy na wspólnych danych zespołu.
                </li>
              </ol>
              {demo && (
                <button
                  className="secondary"
                  onClick={() => show({ type: 'reset' })}
                >
                  Przywróć początkowe dane demo
                </button>
              )}
            </>
          )}
          {modal.type === 'reset' && (
            <>
              <p>
                Usuniesz zmiany wprowadzone w demonstracji na tej przeglądarce.
              </p>
              <div className="sheet-actions">
                <button
                  className="secondary"
                  autoFocus
                  onClick={() => show(null)}
                >
                  Anuluj
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    catalog.resetDemo()
                    clearFilters()
                    show(null)
                    setNotice('Przywrócono dane demo.')
                  }}
                >
                  Przywróć demo
                </button>
              </div>
            </>
          )}
          {modal.type === 'access' && (
            <>
              <p>
                Klucz opiekuna pozwala zmieniać wspólny katalog zespołu. Do
                przetestowania wszystkich operacji wystarczy demo.
              </p>
              {catalog.liveState === 'ready' ? (
                <form
                  className="form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const k = String(
                      new FormData(e.currentTarget).get('access') ?? '',
                    ).trim()
                    if (!k) {
                      setError('Wpisz klucz opiekuna.')
                      return
                    }
                    catalog.setKey(k)
                    catalog.setMode('live')
                    clearFilters()
                    show(null)
                    setNotice('Otwarto katalog zespołu.')
                  }}
                >
                  <label>
                    Klucz opiekuna
                    <input
                      name="access"
                      type="password"
                      autoComplete="off"
                      required
                      defaultValue={catalog.key}
                    />
                  </label>
                  <button className="primary">Otwórz katalog zespołu</button>
                </form>
              ) : (
                <div className="callout">
                  {catalog.liveState === 'loading' ? (
                    'Sprawdzanie połączenia…'
                  ) : (
                    <>
                      {catalog.liveError ||
                        'Ta instalacja korzysta z danych demonstracyjnych.'}{' '}
                      <a href="https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/">
                        Katalog zespołu w Azure
                      </a>{' '}
                      <button onClick={() => void catalog.reload()}>
                        Sprawdź ponownie
                      </button>
                    </>
                  )}
                </div>
              )}
              <button
                className="secondary access-demo"
                onClick={() => {
                  catalog.setKey('')
                  catalog.setMode('demo')
                  clearFilters()
                  show(null)
                  goCatalog()
                }}
              >
                {demo ? 'Korzystaj z demo' : 'Zakończ pracę opiekuna'}
              </button>
            </>
          )}
          {modal && 'id' in modal && !selected && (
            <p>Ten sprzęt został już usunięty.</p>
          )}
          {error && (
            <p className="callout" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
    </>
  )
}
export default App
