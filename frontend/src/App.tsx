import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog, Icon, Wordmark } from './Controls'
import { productImage } from './equipmentVisual'
import { useCatalog } from './useCatalog'
import type { Equipment } from './useCatalog'
import { BorrowForm, CredentialsForm, MyLoans, Overview } from './MemberViews'
import { readOverview, useMember } from './useMember'
import type { ManagedLoan } from './useMember'
import './App.css'

type Modal =
  | { type: 'add' | 'help' | 'access' | 'reset' | 'login' | 'register' | 'loans' | 'overview' }
  | { type: 'detail' | 'edit' | 'delete' | 'borrow'; id: number }
const mainSite = 'https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/'
const guestSite = 'gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net'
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
  const member = useMember()
  const catalog = useCatalog(!!member.user)
  const { items, mode } = catalog
  const demo = mode === 'demo'
  const steward = mode === 'live'
  const memberMode = mode === 'member'
  const [working, setWorking] = useState(false)
  const saving = useRef(false)
  const busy = catalog.busy || working
  const [overview, setOverview] = useState<ManagedLoan[]>([])
  const active = member.loans.filter(loan => !loan.returned_at)
  const guestOnly = window.location.hostname === guestSite
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [modal, setModal] = useState<Modal | null>(() => {
    if (window.location.hash === '#rejestracja') return { type: 'register' }
    if (window.location.hash === '#logowanie') return { type: 'login' }
    return null
  })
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
  const canWrite = demo ? member.state !== 'loading' : catalog.liveState === 'ready'
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 5500)
    return () => window.clearTimeout(timer)
  }, [notice])
  function show(next: Modal | null) {
    setError('')
    if (window.location.hash === '#logowanie' || window.location.hash === '#rejestracja') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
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
    if (saving.current) return false
    saving.current = true
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await run()
      if (close) show(null)
      setNotice(success)
      return true
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Operacja nie powiodła się. Spróbuj ponownie.',
      )
      return false
    } finally {
      saving.current = false
      setWorking(false)
    }
  }
  function authenticate(type: 'login' | 'register', username: string, password: string) {
    const length = Array.from(password).length
    if (type === 'register' && (length < 8 || length > 128)) {
      setError('Hasło musi mieć od 8 do 128 znaków.')
      return
    }
    void action(async () => {
      await member.signIn(type, { username, password })
      catalog.setMode('demo')
      clearFilters()
      await catalog.reload()
    }, type === 'register' ? 'Konto gotowe. Wybierz sprzęt z katalogu.' : 'Zalogowano do wspólnego katalogu.')
  }
  function returnLoan(id: number, close = true) {
    void action(async () => {
      try { await member.returnLoan(id) } finally { await catalog.reload() }
    }, 'Zwrócono sprzęt.', close)
  }
  function openLoans() {
    show({ type: 'loans' })
    void member.reloadLoans()
  }
  function openOverview() {
    show({ type: 'overview' })
    void action(async () => setOverview(await readOverview(catalog.key)), '', false)
  }
  function canChangeStatus(item: Equipment) {
    if (item.status === available) return true
    if (item.status !== borrowed) return false
    if (memberMode) return active.some(loan => loan.equipment_id === item.id)
    return !steward || !overview.some(loan => loan.equipment_id === item.id)
  }
  function changeStatus(item: Equipment) {
    const isReturn = item.status === borrowed
    if (!canChangeStatus(item)) return
    if (memberMode) {
      const owned = active.find(loan => loan.equipment_id === item.id)
      if (isReturn && owned) returnLoan(owned.id)
      else if (!isReturn) show({ type: 'borrow', id: item.id })
      return
    }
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
          {guestOnly ? <a className="account" href={mainSite + '#logowanie'}>Zaloguj się</a> : <button
            className="account"
            disabled={busy}
            onClick={() => memberMode ? openLoans() : show({ type: steward ? 'access' : 'login' })}
          >
            <Icon name="lock" size={15} />
            {memberMode ? 'Moje wypożyczenia' : steward ? 'Ustawienia opiekuna' : 'Zaloguj się'}
          </button>}
        </div>
      </header>
      <main className="frame" id="start">
        <section className="hero" aria-labelledby="welcome">
          <div className="hero-copy">
            <span className="mode-label">
              <i />
              {guestOnly ? 'Demo dla gości' : demo ? 'Interaktywne demo' : steward ? 'Panel opiekuna' : 'Konto · ' + member.user?.username}
            </span>
            <h1 id="welcome">
              Wypożyczalnia <br />
              sprzętu<span>.</span>
            </h1>
            <p>
              {guestOnly ? 'Tutaj testujesz katalog w swojej przeglądarce. Konto, terminy zwrotu i historia wypożyczeń są dostępne w pełnej aplikacji GearPass.' : demo
                ? 'Załóż konto, aby wypożyczyć sprzęt z terminem zwrotu. Bez logowania możesz wypróbować katalog demo w tej przeglądarce.'
                : steward ? 'Zarządzaj sprzętem zespołu i sprawdzaj, kto go wypożyczył oraz kiedy powinien go zwrócić.'
                : 'Wybierz dostępny sprzęt i termin zwrotu. Swoje aktywne wypożyczenia i historię znajdziesz na koncie.'}
            </p>
            <div className="hero-actions">
              {guestOnly ? <a className="primary hero-cta" href={mainSite + '#rejestracja'}>Załóż konto w GearPass <Icon name="arrow" size={17}/></a>
                : demo && <button className="primary hero-cta" onClick={() => show({ type: 'register' })}>Załóż konto <Icon name="arrow" size={17}/></button>}
              <button className={demo ? 'hero-link' : 'primary hero-cta'} onClick={goCatalog}>Przeglądaj sprzęt</button>
              {steward && <button className="hero-link" onClick={openOverview} disabled={busy}>Wypożyczenia zespołu</button>}
            </div>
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
              {!memberMode && <button
                className="dark"
                disabled={!canWrite || busy}
                onClick={() => show({ type: 'add' })}
              >
                <Icon name="plus" size={17} />
                Dodaj sprzęt
              </button>}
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
                  onClick={() => { void catalog.reload(); if (memberMode) void member.reloadLoans() }}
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
                    {canChangeStatus(item) && (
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
              {(items.length > 0 || !memberMode) && <button
                className="secondary"
                onClick={
                  items.length ? clearFilters : () => show({ type: 'add' })
                }
              >
                {items.length ? 'Wyczyść filtry' : 'Dodaj pierwszy sprzęt'}
              </button>}
            </div>
          )}
        </section>
      </main>
      <footer className="frame foot">
        <Wordmark />
        <div className="foot-actions">
          {demo && <button onClick={() => show({ type: 'access' })}>Panel opiekuna</button>}
          <button onClick={() => show({ type: 'help' })}>Pomoc</button>
        </div>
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
              login: 'Zaloguj się',
              register: 'Załóż konto',
              loans: 'Moje wypożyczenia',
              borrow: 'Wypożycz sprzęt',
              overview: 'Wypożyczenia zespołu',
            }[modal.type]
          }
          onClose={() => show(null)}
          busy={busy}
        >
          {(modal.type === 'login' || modal.type === 'register') && (
            member.user ? <p>Twoje konto: <strong>{member.user.username}</strong>. <button className="member-link" onClick={openLoans} disabled={busy}>Moje wypożyczenia</button></p>
              : member.state === 'ready' ? <CredentialsForm register={modal.type === 'register'} busy={busy}
              onSwitch={() => show({ type: modal.type === 'login' ? 'register' : 'login' })}
              onSubmit={(name, password) => authenticate(modal.type === 'register' ? 'register' : 'login', name, password)}/>
              : member.state === 'loading' ? <p role="status">Sprawdzanie połączenia…</p>
              : <div className="callout" role="status">Konta wymagają połączenia ze wspólną ewidencją. Teraz możesz skorzystać z lokalnego demo.{' '}
                {window.location.origin !== new URL(mainSite).origin && <><a href={mainSite}>Otwórz GearPass w Azure</a>{' '}</>}
                <button onClick={() => void member.checkSession()}>Spróbuj ponownie</button>
              </div>
          )}
          {modal.type === 'loans' && member.user && <MyLoans username={member.user.username} loans={member.loans}
            message={member.loansError} loading={member.loansLoading} busy={busy}
            onReturn={id => returnLoan(id, false)} onRefresh={() => void member.reloadLoans()}
            onLogout={() => void action(async () => { await member.logout(); catalog.setMode('demo'); clearFilters() }, 'Wylogowano z konta.')}/>}
          {(modal.type === 'loans' || modal.type === 'borrow') && !member.user && <p>Sesja wygasła. <button className="member-link" onClick={() => show({ type: 'login' })}>Zaloguj się ponownie</button></p>}
          {modal.type === 'borrow' && selected && member.user && <BorrowForm name={selected.name} busy={busy}
            onSubmit={due => void action(async () => {
              try { await member.borrow(selected.id, due) } finally { await catalog.reload() }
            }, 'Wypożyczono: ' + selected.name)}/>}
          {modal.type === 'overview' && steward && (busy ? <p role="status">Wczytywanie wypożyczeń…</p> :
            error ? <button className="secondary" onClick={openOverview}>Spróbuj ponownie</button> : <Overview rows={overview}/>)}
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
              {memberMode && canChangeStatus(selected) && <div className="sheet-actions"><button className="primary" disabled={!canWrite || busy} onClick={() => changeStatus(selected)}>{selected.status === borrowed ? 'Zwróć' : 'Wypożycz'}</button></div>}
              {!memberMode && <div className="sheet-actions">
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
              </div>}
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
                <li><strong>Wypożycz na konto.</strong> Załóż konto lub zaloguj się. W katalogu wybierz „Wypożycz”, wskaż dzień zwrotu i potwierdź.</li>
                <li><strong>Sprawdź termin lub zwróć sprzęt.</strong> Otwórz „Moje wypożyczenia”. Po zwrocie sprzęt wróci do katalogu, a wpis trafi do historii.</li>
                <li><strong>Wypróbuj demo.</strong> Bez logowania możesz dodawać, edytować i usuwać sprzęt oraz zmieniać jego dostępność. Te zmiany zapisują się w tej przeglądarce.</li>
                <li><strong>Opiekuj się katalogiem.</strong> „Panel opiekuna” w stopce otwiera wspólną ewidencję za pomocą klucza.</li>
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
                Klucz opiekuna pozwala zarządzać wspólnym katalogiem i sprawdzać terminy wypożyczeń zespołu. Aby wypożyczyć sprzęt na siebie, wystarczy własne konto.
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
                    void action(async () => {
                      const rows = await readOverview(k)
                      catalog.setKey(k)
                      setOverview(rows)
                      catalog.setMode('live')
                      clearFilters()
                    }, 'Otwarto katalog zespołu.')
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
                  <button className="primary" disabled={busy}>Otwórz katalog zespołu</button>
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
                  setOverview([])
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
