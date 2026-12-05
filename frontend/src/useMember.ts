import { useCallback, useEffect, useRef, useState } from 'react'

type User = { id: number; username: string }
export type Loan = {
  id: number
  equipment_id: number | null
  equipment_name: string
  borrowed_at: string
  due_date: string
  returned_at: string | null
}
export type ManagedLoan = Loan & { username: string }
type Credentials = { username: string; password: string }
type SessionState = 'loading' | 'ready' | 'unavailable'

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Session = { user: User | null }
function validSession(data: Session): boolean {
  return data?.user === null || (Number.isSafeInteger(data?.user?.id) && typeof data?.user?.username === 'string')
}

async function request<T>(path: string, method = 'GET', body?: object, key?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (key) headers['X-GearPass-Key'] = key
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(15000), body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Nie udało się potwierdzić odpowiedzi serwera. Sprawdź połączenie i odśwież dane.')
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: path === 'auth/login' ? 'Nieprawidłowa nazwa użytkownika lub hasło.' : 'Sesja wygasła. Zaloguj się ponownie.',
      403: key ? 'Klucz opiekuna jest nieprawidłowy.' : 'Brak uprawnień do tej operacji.',
      404: 'Nie znaleziono sprzętu lub wypożyczenia. Odśwież katalog.',
      409: path === 'auth/register' ? 'Ta nazwa użytkownika jest już zajęta.' : 'Dostępność tego sprzętu zmieniła się. Sprawdź aktualny katalog.',
      422: path.includes('auth/') ? 'Sprawdź nazwę użytkownika i hasło.' : 'Wybierz dzisiejszy lub późniejszy termin zwrotu.',
      429: 'Zbyt wiele prób. Spróbuj ponownie za chwilę.',
      503: 'Wspólna ewidencja jest teraz niedostępna. Spróbuj ponownie za chwilę.',
    }
    throw new ApiError(response.status, messages[response.status] || 'Serwer nie potwierdził operacji. Spróbuj ponownie.')
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export const readOverview = (key: string) => request<ManagedLoan[]>('loans/overview', 'GET', undefined, key)

export function useMember() {
  const [user, setUser] = useState<User | null>(null)
  const [state, setState] = useState<SessionState>('loading')
  const [loans, setLoans] = useState<Loan[]>([])
  const [loansLoading, setLoansLoading] = useState(false)
  const [loansError, setLoansError] = useState('')
  const generations = useRef({ session: 0, loans: 0 })
  const currentUser = useRef<User | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)

  const acceptUser = useCallback((next: User | null) => {
    if (currentUser.current?.id !== next?.id) {
      generations.current.loans++
      setLoans([])
      setLoansError('')
      setLoansLoading(!!next)
    }
    currentUser.current = next
    setUser(next)
  }, [])

  const checkSession = useCallback(async () => {
    const version = ++generations.current.session
    try {
      const result = await request<Session>('auth/me')
      if (!validSession(result)) throw new Error('Niepoprawna odpowiedź serwera.')
      if (version !== generations.current.session) return
      acceptUser(result.user)
      setState('ready')
    } catch {
      if (version === generations.current.session) setState('unavailable')
    }
  }, [acceptUser])

  const fetchLoans = useCallback(async () => {
    if (!currentUser.current) return
    const version = ++generations.current.loans
    try {
      const rows = await request<Loan[]>('loans/me')
      if (generations.current.loans === version) setLoans(rows)
    } catch (e) {
      if (generations.current.loans !== version) return
      if (e instanceof ApiError && e.status === 401) acceptUser(null)
      else setLoansError(e instanceof Error ? e.message : 'Nie udało się odczytać wypożyczeń.')
    } finally {
      if (generations.current.loans === version) setLoansLoading(false)
    }
  }, [acceptUser])

  const reloadLoans = useCallback(() => {
    if (!currentUser.current) return
    setLoansLoading(true)
    setLoansError('')
    return fetchLoans()
  }, [fetchLoans])

  useEffect(() => {
    const versions = generations.current
    // Restore the HttpOnly session from the server on initial mount.
    const refresh = () => { void checkSession() }
    refresh()
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel.current = new BroadcastChannel('gearpass.account')
        channel.current.onmessage = refresh
      } catch {
        // Storage-restricted tabs can still use their same-origin session.
      }
    }
    return () => {
      versions.session++
      versions.loans++
      channel.current?.close()
      channel.current = null
    }
  }, [checkSession])
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    // Rehydrate the account's data whenever the session identity changes.
    const load = () => { void fetchLoans() }
    load()
  }, [fetchLoans, userId])

  async function signIn(mode: 'login' | 'register', credentials: Credentials) {
    const result = await request<{user: User}>('auth/' + mode, 'POST', credentials)
    if (!validSession(result) || !result.user) throw new Error('Serwer nie potwierdził zalogowania.')
    generations.current.session++
    acceptUser(result.user)
    setState('ready')
    channel.current?.postMessage('changed')
  }
  async function logout() {
    await request('auth/logout', 'POST')
    generations.current.session++
    acceptUser(null)
    channel.current?.postMessage('changed')
  }
  async function writeLoan(path: string, body?: object) {
    try {
      await request(path, 'POST', body)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) acceptUser(null)
      throw e
    } finally {
      await reloadLoans()
    }
  }
  return { user, state, loans, loansError, loansLoading, checkSession, reloadLoans, signIn, logout,
    borrow: (equipment_id: number, due_date: string) => writeLoan('loans', { equipment_id, due_date }),
    returnLoan: (id: number) => writeLoan('loans/' + id + '/return'),
  }
}
