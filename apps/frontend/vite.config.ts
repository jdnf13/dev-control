import { defineConfig } from 'vite';
import tailwindcss from 'tailwindcss';

// La versión de Chromium de Silk no está verificada: salida conservadora (ES2019 / Chrome 80).
// Sin @vitejs/plugin-react: el JSX lo transforma el propio Vite; no se necesita Fast Refresh.
export default defineConfig({
  css: { postcss: { plugins: [tailwindcss()] } },
  build: {
    target: ['es2019', 'chrome80'],
    cssTarget: 'chrome80',
    sourcemap: false,
    reportCompressedSize: true,
  },
  server: {
    // Desarrollo: proxy al backend HTTPS local (certificado propio).
    proxy: {
      '/api': { target: 'https://192.168.20.98:7443', secure: false },
      '/socket.io': { target: 'https://192.168.20.98:7443', secure: false, ws: true },
    },
  },
});
