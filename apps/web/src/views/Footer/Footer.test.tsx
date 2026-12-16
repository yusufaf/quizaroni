// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import Footer from './Footer';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

describe('Footer', () => {
    it('links to the docs in a new tab, announced as such', () => {
        render(
            <ThemeProvider theme={createTheme()}>
                <Footer />
            </ThemeProvider>
        );
        const docs = screen.getByRole('link', {
            name: /nav\.docs.*nav\.opensInNewTab/,
        });
        expect(docs.getAttribute('href')).toBe(
            'https://docs.quizaroni.yusufaf.dev'
        );
        expect(docs.getAttribute('target')).toBe('_blank');
        expect(docs.getAttribute('rel')).toBe('noopener noreferrer');
        expect(docs.getAttribute('hreflang')).toBe('en');
    });
});
