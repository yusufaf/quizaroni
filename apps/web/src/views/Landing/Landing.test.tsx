// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import i18n from 'i18n';
import { createLightTheme } from 'shared/theme/themes';
import Landing from './Landing';

const SignUpProbe = () => (
    <p data-testid="from">{String(useLocation().state?.from)}</p>
);

const renderLanding = () =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <MemoryRouter initialEntries={['/']}>
                <Routes>
                    <Route path="/" element={<Landing />} />
                    <Route path="/signUp" element={<SignUpProbe />} />
                </Routes>
            </MemoryRouter>
        </ThemeProvider>
    );

describe('Landing', () => {
    beforeAll(async () => {
        await i18n.changeLanguage('en');
        // framer-motion's whileInView needs it, and jsdom has none.
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                observe() {}
                unobserve() {}
                disconnect() {}
            }
        );
    });

    afterAll(() => {
        vi.unstubAllGlobals();
    });

    it('sends the import feature card to sign-up, then the import page', () => {
        renderLanding();
        fireEvent.click(
            screen.getByRole('link', { name: 'Create or import in seconds' })
        );
        expect(screen.getByTestId('from').textContent).toBe('/import');
    });

    it('sends the switching call to action to sign-up, then the import page', () => {
        renderLanding();
        const section = screen.getByRole('region', {
            name: 'Switching from Quizlet or Anki?',
        });
        fireEvent.click(
            within(section).getByRole('link', { name: 'Sign Up and Import' })
        );
        expect(screen.getByTestId('from').textContent).toBe('/import');
    });

    it('links to the comparison pages in the docs', () => {
        renderLanding();
        for (const [name, path] of [
            [/^Compare with Quizlet/, 'quizlet'],
            [/^Compare with Anki/, 'anki'],
        ] as const) {
            expect(
                screen.getByRole('link', { name }).getAttribute('href')
            ).toBe(`https://docs.quizaroni.com/compare/${path}/`);
        }
    });

    it('links no other feature card', () => {
        renderLanding();
        for (const title of [
            'Study modes that stick',
            'Remember it with spaced repetition',
            'Share it, or keep it yours',
        ]) {
            expect(screen.getByText(title).closest('a')).toBeNull();
        }
    });
});
