import { createRoot } from 'react-dom/client';
import { App } from './App';
import { checkAuth, startConnection } from './api/connection';
import { getState } from './store/store';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// Arranque: comprobar sesión y, si es válida (o el host no responde pero había sesión),
// abrir el WebSocket; Socket.IO reintenta solo hasta que el host vuelva.
void checkAuth().then(() => {
  if (getState().auth === 'in') startConnection();
});

// Service Worker: solo en contexto seguro (CA local instalada en la tablet).
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* certificado no confiable: la app funciona igual, sin recarga offline */
    });
  });
}
