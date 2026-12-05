import { useCallback, useEffect, useRef, useState } from 'react';
import examples from './mockData.json';

export interface Equipment {
  id: number;
  name: string;
  category: string;
  status: string;
}

export type EquipmentDraft = Omit<Equipment, 'id'>;
type CatalogMode = 'demo' | 'live';
type LiveState = 'loading' | 'ready' | 'unavailable';
type Mutation =
  | { method: 'POST'; draft: EquipmentDraft }
  | { method: 'PUT'; id: number; draft: EquipmentDraft }
  | { method: 'DELETE'; id: number };

const demoStorageKey = 'gearpass.demo.catalog.v1';
const equipmentPath = '/api/equipment';
const storageWarningMessage = 'Ta przeglądarka nie zapisuje zmian demonstracyjnych. Będą dostępne do zamknięcia strony.';

function isEquipment(value: unknown): value is Equipment {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Partial<Equipment>;
  return Number.isSafeInteger(row.id) && typeof row.name === 'string'
    && typeof row.category === 'string' && typeof row.status === 'string';
}

function isCatalog(value: unknown): value is Equipment[] {
  return Array.isArray(value) && value.every(isEquipment)
    && new Set(value.map(item => item.id)).size === value.length;
}

function readDemo(): Equipment[] | null | undefined {
  try {
    const raw = localStorage.getItem(demoStorageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isCatalog(parsed) ? parsed : null;
  } catch {
    return undefined;
  }
}

function normalize(draft: EquipmentDraft): EquipmentDraft {
  const name = draft.name.trim();
  const category = draft.category.trim();
  const status = draft.status.trim();
  if (name.length < 2 || name.length > 120) throw new Error('Nazwa musi mieć od 2 do 120 znaków.');
  if (!category || category.length > 80) throw new Error('Kategoria musi mieć od 1 do 80 znaków.');
  if (!status || status.length > 80) throw new Error('Wybierz prawidłowy status sprzętu.');
  return { name, category, status };
}

function applyDemo(rows: Equipment[], action: Mutation): Equipment[] {
  if (action.method === 'POST') {
    // IDs from a deleted item must never point to a newly added item in another tab.
    const id = rows.reduce((next, item) => Math.max(next, item.id + 1), Date.now());
    return [...rows, { ...action.draft, id }];
  }
  if (!rows.some(item => item.id === action.id)) throw new Error('Tego sprzętu już nie ma w katalogu.');
  if (action.method === 'DELETE') return rows.filter(item => item.id !== action.id);
  return rows.map(item => item.id === action.id ? { ...action.draft, id: action.id } : item);
}

function responseError(status: number): Error {
  switch (status) {
    case 409: return new Error('Sprzęt ma aktywne wypożyczenie. Zmiana jest możliwa po jego zwrocie.');
    case 403: return new Error('Klucz opiekuna jest nieprawidłowy.');
    case 404: return new Error('Tego sprzętu już nie ma w katalogu. Odśwież listę.');
    case 400:
    case 422: return new Error('Sprawdź nazwę, kategorię i status sprzętu.');
    case 503: return new Error('Baza sprzętu jest chwilowo niedostępna. Spróbuj ponownie.');
    default: return new Error(`Serwer zwrócił błąd HTTP ${status}. Spróbuj ponownie.`);
  }
}

async function fetchLiveCatalog(signal: AbortSignal): Promise<Equipment[]> {
  const options = { signal, cache: 'no-store' as const };
  const health = await fetch('/api/health', options);
  if (!health.ok) throw responseError(health.status);
  if ((await health.json()).storage !== 'postgresql') {
    throw new Error('To środowisko udostępnia katalog demonstracyjny. Katalog zespołu wymaga połączenia z PostgreSQL.');
  }
  const response = await fetch(equipmentPath, options);
  if (!response.ok) throw responseError(response.status);
  const rows: unknown = await response.json();
  if (!isCatalog(rows)) throw new Error('Serwer zwrócił niepoprawne dane katalogu.');
  return rows;
}

export function useCatalog(signedIn: boolean) {
  const [selectedMode, changeMode] = useState<CatalogMode>('demo');
  const mode = signedIn ? 'member' : selectedMode;
  const [key, setKey] = useState('');
  const [demo, setDemo] = useState<Equipment[] | null>(() => readDemo() ?? null);
  const [live, setLive] = useState<Equipment[] | null>(null);
  const [liveState, setLiveState] = useState<LiveState>('loading');
  const [liveError, setLiveError] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const writePending = useRef(false);
  const activeRead = useRef<AbortController | null>(null);
  const memoryOnly = useRef(false);
  const latestDemo = useRef(demo);

  const readLive = useCallback(() => {
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    return fetchLiveCatalog(controller.signal).then(rows => {
      if (activeRead.current !== controller) return;
      setLive(rows);
      setLiveError('');
      setLiveState('ready');
    }).catch((error: unknown) => {
      if (activeRead.current !== controller) return;
      const fromServer = error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError);
      setLiveError(fromServer && !controller.signal.aborted
        ? error.message : 'Nie udało się połączyć z katalogiem zespołu. Spróbuj ponownie.');
      setLiveState('unavailable');
    }).finally(() => {
      clearTimeout(timeout);
      if (activeRead.current === controller) activeRead.current = null;
    });
  }, []);

  const reload = useCallback(async () => {
    if (writePending.current) return;
    setLiveState('loading');
    setLiveError('');
    await readLive();
  }, [readLive]);

  useEffect(() => {
    void readLive();
    const sync = (event: StorageEvent) => {
      if (event.key === demoStorageKey || event.key === null) {
        if (!memoryOnly.current) {
          const rows = readDemo();
          if (rows !== undefined) {
            latestDemo.current = rows;
            setDemo(rows);
          }
        }
      }
    };
    window.addEventListener('storage', sync);
    return () => {
      activeRead.current?.abort();
      activeRead.current = null;
      window.removeEventListener('storage', sync);
    };
  }, [readLive]);

  function setMode(next: CatalogMode) {
    if (writePending.current) return;
    changeMode(next);
    if (next === 'demo') setKey('');
    else void reload();
  }

  function saveDemo(rows: Equipment[] | null) {
    try {
      if (rows === null) localStorage.removeItem(demoStorageKey);
      else localStorage.setItem(demoStorageKey, JSON.stringify(rows));
      memoryOnly.current = false;
      setStorageWarning('');
    } catch {
      memoryOnly.current = true;
      setStorageWarning(storageWarningMessage);
    }
    latestDemo.current = rows;
    setDemo(rows);
  }

  async function mutate(action: Mutation) {
    if (writePending.current) throw new Error('Trwa zapisywanie poprzedniej zmiany.');
    writePending.current = true;
    setBusy(true);
    let refreshAfterWrite = false;
    try {
      if (mode === 'demo') {
        const save = () => {
          const latest = memoryOnly.current ? latestDemo.current : readDemo();
          const previous = latest === undefined ? latestDemo.current : latest;
          saveDemo(applyDemo(previous ?? live ?? examples, action));
        };
        try {
          if (navigator.locks) await navigator.locks.request(demoStorageKey, save);
          else save();
        } catch (error) {
          // Embedded previews can disallow Web Locks and still support an in-memory demo.
          if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error;
          save();
        }
        return;
      }
      if (mode === 'member') throw new Error('Do zarządzania sprzętem użyj panelu opiekuna.');
      if (liveState !== 'ready') throw new Error('Odśwież katalog zespołu przed zapisaniem zmian.');
      if (!key.trim()) throw new Error('Wprowadź klucz opiekuna, aby zmienić katalog zespołu.');
      activeRead.current?.abort();
      activeRead.current = null;
      const headers = { 'X-GearPass-Key': key.trim(), 'Content-Type': 'application/json' };
      const path = 'id' in action ? `${equipmentPath}/${action.id}` : equipmentPath;
      let response: Response;
      try {
        response = await fetch(path, {
          method: action.method,
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          body: 'draft' in action ? JSON.stringify(action.draft) : undefined,
        });
      } catch {
        throw new Error('Nie udało się potwierdzić zapisu. Odśwież katalog przed ponowną próbą.');
      }
      if (!response.ok) throw responseError(response.status);
      if (action.method === 'DELETE') {
        setLive(rows => rows?.filter(item => item.id !== action.id) ?? []);
      } else {
        const result = await response.json().catch(() => null);
        const row = action.method === 'POST' ? result?.data : result?.updated_data;
        if (isEquipment(row)) {
          setLive(rows => [...(rows ?? []).filter(item => item.id !== row.id), row].sort((a, b) => a.id - b.id));
        } else {
          // A successful HTTP write is final, even if its response cannot be displayed.
          refreshAfterWrite = true;
        }
      }
    } finally {
      writePending.current = false;
      setBusy(false);
      if (refreshAfterWrite) await reload();
    }
  }

  async function create(draft: EquipmentDraft) {
    await mutate({ method: 'POST', draft: normalize(draft) });
  }

  async function update(id: number, draft: EquipmentDraft) {
    await mutate({ method: 'PUT', id, draft: normalize(draft) });
  }

  async function remove(id: number) {
    await mutate({ method: 'DELETE', id });
  }

  function resetDemo() {
    if (mode === 'demo' && !writePending.current) saveDemo(null);
  }

  const items = mode === 'demo' ? demo ?? live ?? examples : live ?? [];
  return { items, mode, setMode, liveState, liveError, reload, key, setKey, busy, create, update, remove, resetDemo, storageWarning };
}
