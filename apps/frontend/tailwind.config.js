/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Pantallas bajas (p. ej. Silk con barras: 961×415). Activa el modo compacto.
      screens: { short: { raw: '(max-height: 520px)' } },
      colors: {
        bg: '#0f1115',
        panel: '#181b22',
        line: '#262a33',
        muted: '#8a91a0',
        ok: '#3fb950',
        warn: '#d29922',
        bad: '#f85149',
        accent: '#58a6ff',
      },
    },
  },
  plugins: [],
};
