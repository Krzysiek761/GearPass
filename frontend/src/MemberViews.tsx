import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Loan, ManagedLoan } from './useMember'

const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit',
})
const dateLabel = new Intl.DateTimeFormat('pl-PL', {
  timeZone: 'Europe/Warsaw', day: 'numeric', month: 'short', year: 'numeric',
})
function formatDate(value: string) {
  return dateLabel.format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value))
}

export function CredentialsForm({ register, busy, onSwitch, onSubmit }: {
  register: boolean
  busy: boolean
  onSwitch: () => void
  onSubmit: (username: string, password: string) => void
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    onSubmit(String(form.get('username')).trim(), String(form.get('password')))
  }
  return <>
    <p>{register ? 'Wybierz nazwę i hasło. Po rejestracji możesz od razu wypożyczyć sprzęt z terminem zwrotu.' : 'Zaloguj się, aby wypożyczyć sprzęt lub sprawdzić termin zwrotu.'}</p>
    <form className="form" onSubmit={submit}>
      <label>Nazwa użytkownika
        <input name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
          required minLength={register ? 3 : undefined} maxLength={32}
          pattern={register ? '[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,31}' : undefined}
          aria-describedby={register ? 'username-help' : undefined}/>
        {register && <small id="username-help">3–32 znaki. Zacznij od litery lub cyfry. Używaj liter bez polskich znaków, cyfr, kropki, myślnika lub podkreślenia.</small>}
      </label>
      <label>Hasło
        <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
          required aria-describedby={register ? 'password-help' : undefined}/>
        {register && <small id="password-help">Od 8 do 128 znaków.</small>}
      </label>
      <button className="primary" disabled={busy}>{busy ? 'Proszę czekać…' : register ? 'Utwórz konto' : 'Zaloguj się'}</button>
    </form>
    <button className="member-link" onClick={onSwitch} disabled={busy}>{register ? 'Masz już konto? Zaloguj się' : 'Nie masz konta? Załóż konto'}</button>
  </>
}

export function BorrowForm({ name, busy, onSubmit }: {
  name: string; busy: boolean; onSubmit: (due: string) => void
}) {
  const [today] = useState(() => calendar.format(new Date()))
  const nextWeek = new Date(today + 'T12:00:00Z')
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
  const [due, setDue] = useState(calendar.format(nextWeek))
  return <>
    <p>Wypożyczasz <strong>{name}</strong>. Wybierz dzień, do którego zwrócisz sprzęt.</p>
    <form className="form" onSubmit={e => { e.preventDefault(); onSubmit(due) }}>
      <label>Termin zwrotu
        <input type="date" name="due_date" min={today} required value={due} onChange={e => setDue(e.target.value)}/>
      </label>
      <button className="primary" disabled={busy}>{busy ? 'Zapisywanie…' : 'Potwierdź wypożyczenie'}</button>
    </form>
  </>
}

function LoanList({ rows, onReturn, busy }: {
  rows: (Loan | ManagedLoan)[]; onReturn?: (id: number) => void; busy: boolean
}) {
  const [today] = useState(() => calendar.format(new Date()))
  return <ul className="loans-list">
    {rows.map(row => <li key={row.id}>
      <div>
        <strong>{row.equipment_name}</strong>
        {'username' in row && <span>Użytkownik: {row.username}</span>}
        <span>Wypożyczono {formatDate(row.borrowed_at)}</span>
        <span className={!row.returned_at && row.due_date < today ? 'overdue' : undefined}>
          Termin zwrotu: {formatDate(row.due_date)}{!row.returned_at && row.due_date < today && ' · Po terminie'}
        </span>
        {row.returned_at && <span>Zwrócono {formatDate(row.returned_at)}</span>}
      </div>
      {!row.returned_at && onReturn && <button className="lend" disabled={busy} onClick={() => onReturn(row.id)}>Zwróć</button>}
    </li>)}
  </ul>
}

export function MyLoans({ username, loans, loading, message, busy, onReturn, onRefresh, onLogout }: {
  username: string; loans: Loan[]; loading: boolean; message: string; busy: boolean;
  onReturn: (id: number) => void; onRefresh: () => void; onLogout: () => void
}) {
  const active = loans.filter(row => !row.returned_at)
  const history = loans.filter(row => row.returned_at)
  return <>
    <div className="profile-bar"><span>Konto <strong>{username}</strong></span><button className="details" onClick={onLogout} disabled={busy}>Wyloguj się</button></div>
    {message && <p className="callout" role="alert">{message} <button onClick={onRefresh}>Spróbuj ponownie</button></p>}
    {loading && <p role="status">Wczytywanie wypożyczeń…</p>}
    {!message && (!loading || loans.length > 0) && <>
      <h3 className="loans-heading">Aktywne wypożyczenia ({active.length})</h3>
      {active.length ? <LoanList rows={active} busy={busy} onReturn={onReturn}/> : <p>Nie masz teraz wypożyczonego sprzętu. W katalogu wybierz „Wypożycz”, aby ustalić termin zwrotu.</p>}
      <h3 className="loans-heading">Historia zwrotów ({history.length})</h3>
      {history.length ? <LoanList rows={history} busy={busy}/> : <p>Po zwrocie sprzętu znajdziesz go tutaj.</p>}
    </>}
  </>
}

export function Overview({ rows }: { rows: ManagedLoan[] }) {
  return rows.length
    ? <LoanList rows={rows} busy={false}/>
    : <p>Użytkownicy nie mają teraz aktywnych wypożyczeń.</p>
}
