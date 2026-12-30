// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import Footer from './Footer';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

const renderFooter = () =>
    render(
        <ThemeProvider theme={createTheme()}>
            <Footer />
        </ThemeProvider>
    );

describe('Footer', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('links to the docs in a new tab, announced as such', () => {
        renderFooter();
        const docs = screen.getByRole('link', {
            name: /nav\.docs.*nav\.opensInNewTab/,
        });
        expect(docs.getAttribute('href')).toBe(
            'https://docs.quizaroni.com'
        );
        expect(docs.getAttribute('target')).toBe('_blank');
        expect(docs.getAttribute('rel')).toBe('noopener noreferrer');
        expect(docs.getAttribute('hreflang')).toBe('en');
    });

    it('links to the privacy policy when the build sets one', () => {
        vi.stubEnv('VITE_PRIVACY_URL', 'https://privacy.example/');
        renderFooter();
        const privacy = screen.getByRole('link', {
            name: /footer\.privacy.*nav\.opensInNewTab/,
        });
        expect(privacy.getAttribute('href')).toBe('https://privacy.example/');
        expect(privacy.getAttribute('target')).toBe('_blank');
    });

    it('has no privacy link on other servers', () => {
        vi.stubEnv('VITE_PRIVACY_URL', '');
        renderFooter();
        expect(
            screen.queryByRole('link', { name: /footer\.privacy/ })
        ).toBeNull();
    });

    it('links to what is new in a new tab, announced as such', () => {
        renderFooter();
        const link = screen.getByRole('link', {
            name: /nav\.whatsNew.*nav\.opensInNewTab/,
        });
        expect(link.getAttribute('href')).toBe(
            'https://docs.quizaroni.com/whats-new/'
        );
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
        expect(link.getAttribute('hreflang')).toBe('en');
    });
});
