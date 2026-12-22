/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { arcade: ['"Arial Black"', 'Impact', 'system-ui', 'sans-serif'] },
      colors: { blue: { team: '#2f7bff' }, orange: { team: '#ff8a1f' } },
    },
  },
  plugins: [],
}
