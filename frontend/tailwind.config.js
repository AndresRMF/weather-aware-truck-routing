/** @type {import('tailwindcss').Config} */
// Colours come from CSS variables (src/index.css): one palette, defined once.
const v = (name) => `var(--${name})`
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: v('f'), paper2: v('f2'), paper3: v('f3'), sheet: v('so'),
        ink: v('t'), strong: v('a'), muted: v('q'), line: v('l'), rule: v('l2'),
        accent: v('ac'), ok: v('ok'), bad: v('no'), info: v('in'),
      },
      fontFamily: {
        sans: ['Barlow', 'system-ui', 'sans-serif'],
        cond: ['"Barlow Condensed"', 'Barlow', 'system-ui', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '0', sm: '0', md: '0', lg: '0', xl: '0', full: '9999px' },
      boxShadow: { DEFAULT: 'none', sm: 'none', md: 'none', lg: 'none' },
    },
  },
  plugins: [],
}
