// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { createLightTheme } from 'shared/theme/themes';
import LearnLanguage from './LearnLanguage';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const renderCourses = (languages: Record<string, unknown>) => {
    const courses = Object.entries(languages).map(([title, termLanguage]) => ({
        slug: title.toLowerCase(),
        title,
        termLanguage,
    }));
    vi.stubGlobal('fetch', async () =>
        Response.json({ enabled: true, courses })
    );
    render(
        <ThemeProvider theme={createLightTheme()}>
            <QueryClientProvider
                client={
                    new QueryClient({
                        defaultOptions: { queries: { retry: false } },
                    })
                }
            >
                <MemoryRouter>
                    <LearnLanguage />
                </MemoryRouter>
            </QueryClientProvider>
        </ThemeProvider>
    );
};

// The name must match exactly, so this also fails if a flag adds to it.
const button = (name: string) => screen.findByRole('link', { name });
const flagOf = async (name: string) =>
    (await button(name)).querySelector('svg');

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('LearnLanguage', () => {
    it('shows a different flag before each title', async () => {
        const languages = {
            French: 'fr',
            German: 'de',
            Italian: 'it',
            Spanish: 'es',
        };
        renderCourses(languages);

        const drawings = new Set<string>();
        for (const title of Object.keys(languages)) {
            const flag = await flagOf(title);
            expect(flag?.getAttribute('aria-hidden')).toBe('true');
            expect((await button(title)).firstElementChild?.contains(flag)).toBe(
                true
            );
            drawings.add(flag!.innerHTML);
        }
        expect(drawings.size).toBe(4);
    });

    it('ignores the region and case of the language', async () => {
        renderCourses({ Plain: 'es', Region: 'es-MX', Capitals: 'ES' });

        const plain = (await flagOf('Plain'))!.innerHTML;
        expect((await flagOf('Region'))?.innerHTML).toBe(plain);
        expect((await flagOf('Capitals'))?.innerHTML).toBe(plain);
    });

    it('shows the title alone without a flag for the language', async () => {
        renderCourses({
            French: 'fr',
            Dutch: 'nl',
            Missing: undefined,
            Malformed: 5,
        });

        expect(await flagOf('French')).toBeTruthy();
        for (const title of ['Dutch', 'Missing', 'Malformed']) {
            const link = await button(title);
            expect(link.querySelector('svg')).toBeNull();
            expect(link.querySelector('.MuiButton-startIcon')).toBeNull();
        }
    });
});
