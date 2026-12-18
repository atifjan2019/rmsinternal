/** @type {import('tailwindcss').Config} */
export default {
    content: ['./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue}'],
    theme: {
        extend: {
            colors: {
                primary: '#EE314F',
                'primary-hover': '#d42a45',
                // The admin's glass look (same language as Webspires Hub and MTF). New names only,
                // so nothing the public review pages use changes. Values live in globals.css.
                'primary-soft': 'rgb(238 49 79 / 0.1)',
                'primary-ink': '#b0213a',
                ink: '#15181d',
                body: '#3a3f4a',
                muted: '#5d6472',
                faint: '#6f7582',
                line: 'var(--g-line)',
                'line-strong': 'var(--g-line-strong)',
                rail: 'var(--g-rail)',
                seg: 'var(--g-seg)',
                page: 'var(--g-page)',
                card: 'var(--g-card)',
                field: 'var(--g-field)',
                edge: 'var(--g-edge)',
                glass: 'var(--g-glass)',
                'glass-thick': 'var(--g-glass-thick)',
                backdrop: 'rgb(22 24 34 / 0.32)',
            },
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                display: ['Outfit', 'sans-serif'],
            },
            borderRadius: {
                card: '1.25rem',
                bar: '1.375rem',
            },
            boxShadow: {
                ctl: '0 1px 2px rgb(30 34 60 / 0.05)',
                seg: '0 1px 2px rgb(30 34 60 / 0.1), 0 2px 8px -2px rgb(30 34 60 / 0.14)',
                card: '0 1px 2px rgb(30 34 60 / 0.04), 0 10px 30px -8px rgb(30 34 60 / 0.1)',
                pop: '0 2px 8px rgb(30 34 60 / 0.08), 0 18px 48px -8px rgb(30 34 60 / 0.24)',
                primary: 'inset 0 1px 0 rgb(255 255 255 / 0.28), 0 1px 2px rgb(30 34 60 / 0.12), 0 6px 16px -6px #EE314F',
                focus: '0 1px 2px rgb(30 34 60 / 0.05), 0 0 0 3px rgb(238 49 79 / 0.22)',
            },
            transitionTimingFunction: {
                glass: 'cubic-bezier(0.32, 0.72, 0, 1)',
            },
        },
    },
    plugins: [],
}
