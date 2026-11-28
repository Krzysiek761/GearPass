import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import './App.css';
import mockData from './mockData.json';

interface Equipment {
  id: number;
  name: string;
  category: string;
  status: string;
}

const offlineMessage = 'Brak połączenia z siecią. Sprawdź połączenie i spróbuj ponownie.';
const serviceMessage = 'Katalog jest chwilowo niedostępny. Spróbuj ponownie za chwilę.';

async function loadEquipment(signal?: AbortSignal): Promise<Equipment[]> {
  const response = await fetch('/api/equipment', { signal });
  if (!response.ok) throw new Error();
  return response.json();
}

function App() {
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [mode, setMode] = useState<'loading' | 'demo' | 'database' | 'error'>('loading');
  const [offline, setOffline] = useState(!navigator.onLine);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('offline', update);
    window.addEventListener('online', update);
    return () => {
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    };
  }, []);

  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    async function load() {
      setMode('loading');
      setMessage('');
      try {
        const response = await fetch('/api/health', { signal: controller.signal });
        if (!response.ok) throw new Error();
        const health = await response.json();
        if (health.status !== 'ok') throw new Error();
        const database = health.storage === 'postgresql';
        const items = database ? await loadEquipment(controller.signal) : mockData;
        if (!controller.signal.aborted) {
          setEquipment(items);
          setMode(database ? 'database' : 'demo');
        }
      } catch {
        if (!controller.signal.aborted) setMode('error');
      }
    }
    void load();
    return () => controller.abort();
  }, [offline, attempt]);

  async function addEquipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || offline) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get('name') ?? '').trim();
    const category = String(values.get('category') ?? '').trim();
    const key = String(values.get('key') ?? '');
    if ([...name].length < 2 || [...name].length > 120) {
      setMessage('Nazwa sprzętu musi mieć od 2 do 120 znaków.');
      return;
    }
    if (!category || [...category].length > 80) {
      setMessage('Kategoria musi mieć od 1 do 80 znaków.');
      return;
    }
    if (!key) {
      setMessage('Wpisz klucz zapisu.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GearPass-Key': key },
        body: JSON.stringify({ name, category }),
      });
      if (response.status === 403) {
        setMessage('Podaj prawidłowy klucz zapisu.');
        return;
      }
      if (!response.ok) {
        setMessage(response.status === 422 ? 'Sprawdź nazwę i kategorię sprzętu.' : serviceMessage);
        return;
      }
      const { data } = await response.json();
      setEquipment(items => [...items, data]);
      setMessage('Sprzęt został zapisany.');
      form.reset();
    } catch {
      setMessage(navigator.onLine
        ? 'Nie udało się potwierdzić zapisu. Odśwież katalog, zanim spróbujesz ponownie.'
        : offlineMessage);
    } finally {
      setSaving(false);
    }
  }

  const showCatalog = !offline && (mode === 'demo' || mode === 'database');
  return (
    <div style={{ padding: '20px', fontFamily: 'sans-serif' }}>
      <h1>Katalog Sprzętu - GearPass</h1>
      {offline && <p role="alert">{offlineMessage}</p>}
      {!offline && mode === 'loading' && <p role="status">Ładowanie katalogu…</p>}
      {!offline && mode === 'error' && <>
        <p role="alert">{serviceMessage}</p>
        <button type="button" onClick={() => setAttempt(n => n + 1)}>Spróbuj ponownie</button>
      </>}
      {showCatalog && (
      <table border={1} cellPadding={10} style={{ borderCollapse: 'collapse', width: '100%', textAlign: 'left' }}>
        <thead>
          <tr style={{ backgroundColor: '#f0f0f0', color: '#242424' }}>
            <th>ID</th>
            <th>Nazwa sprzętu</th>
            <th>Kategoria</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {equipment.map((item) => (
            <tr key={item.id}>
              <td>{item.id}</td>
              <td>{item.name}</td>
              <td>{item.category}</td>
              <td style={{ color: item.status === 'Dostępny' ? '#3b9e56' : '#df4e55', fontWeight: 'bold' }}>
                {item.status}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
      {showCatalog && mode === 'database' && (
        <form onSubmit={addEquipment} noValidate style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '20px' }}>
          <label>Nazwa sprzętu <input name="name" required /></label>
          <label>Kategoria <input name="category" required /></label>
          <label>Klucz zapisu <input name="key" type="password" autoComplete="off" required /></label>
          <button disabled={saving} type="submit">{saving ? 'Zapisuję…' : 'Dodaj sprzęt'}</button>
        </form>
      )}
      {showCatalog && message && <p role="status">{message}</p>}
    </div>
  );
}

export default App;
