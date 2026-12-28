/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // celular: tela baixa (deitado), em pé e apontador = dedo
      screens: {
        baixa: { raw: '(max-height: 559px) and (orientation: landscape)' },
        empe: { raw: '(max-width: 600px) and (orientation: portrait)' },
        toque: { raw: '(pointer: coarse)' },
      },
      fontFamily: { arcade: ['"Arial Black"', 'Impact', 'system-ui', 'sans-serif'] },
      colors: { blue: { team: '#2f7bff' }, orange: { team: '#ff8a1f' } },
    },
  },
  plugins: [],
}
