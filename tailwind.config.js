/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        linen: '#FAF8F5',
        sand: '#F2EDE4',
        line: '#E6DFD3',
        ink: '#232322',
        forest: { DEFAULT: '#3B5240', hover: '#2F4233', light: '#526E58', soft: '#EBF0EC' },
        ochre: { DEFAULT: '#B8895A', soft: '#F7EFE6' },
        frost: { DEFAULT: '#3B6E8C', soft: '#EBF4FA' },
        terracotta: { DEFAULT: '#B85442', soft: '#FBECE9' },
        honey: { DEFAULT: '#B27724', soft: '#FDF4E3' },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 4px 20px -2px rgba(35, 35, 34, 0.05)',
        lifted: '0 12px 32px -8px rgba(35, 35, 34, 0.18)',
      },
    },
  },
  plugins: [],
};
