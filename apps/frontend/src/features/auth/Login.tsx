import { useState, type FormEvent } from 'react';
import { api, ApiFailure } from '../../api/client';
import { startConnection } from '../../api/connection';
import { setState } from '../../store/store';

export function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/login', { method: 'POST', body: { password } });
      setPassword('');
      setState({ auth: 'in' });
      startConnection();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : 'Error inesperado');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex h-full items-center justify-center p-6">
      <form onSubmit={submit} className="card w-full max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-bold tracking-wide">DEV CONTROL</h1>
        <p className="text-sm text-muted">Acceso restringido a la red local.</p>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Contraseña"
          className="h-14 w-full rounded-xl border border-line bg-bg px-4 text-lg outline-none focus:border-accent"
        />
        {error && <p className="text-sm text-bad">{error}</p>}
        <button type="submit" disabled={busy || !password} className="btn btn-primary w-full text-lg">
          {busy ? 'Comprobando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
