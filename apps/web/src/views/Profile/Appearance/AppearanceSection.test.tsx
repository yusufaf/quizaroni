// @vitest-environment jsdom
import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from '@testing-library/react';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { CustomThemeProvider } from 'shared/theme/ThemeProvider';
import {
    DEFAULT_THEME_PREFS,
    defaultStoredTheme,
    flatten,
    readStoredTheme,
    writeStoredTheme,
    type ThemePrefs,
} from 'shared/theme/prefs';
import { THEMES } from 'shared/theme/registry';
import { DARK_THEME_IDS, LIGHT_THEME_IDS } from 'shared/theme/themeIds';
import { normColor, stubMatchMedia } from 'shared/theme/themeTestUtils';
import AppearanceSection from './AppearanceSection';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

const renderSection = () =>
    render(
        <CustomThemeProvider>
            <AppearanceSection />
        </CustomThemeProvider>
    );

const slot = (key: 'profile.lightTheme' | 'profile.darkTheme') =>
    screen.getByRole('group', { name: key });

const seed = (prefs: Partial<ThemePrefs>, userId: string | null = null) => {
    const full = { ...DEFAULT_THEME_PREFS, ...prefs };
    writeStoredTheme({
        ...defaultStoredTheme(),
        prefs: full,
        sync: { userId, synced: userId ? flatten(full) : {}, pending: {} },
    });
};

// What the picker shows for a theme, given the identity `t` mock.
const shownName = (id: keyof typeof THEMES) =>
    THEMES[id].name ?? THEMES[id].nameKey;

beforeEach(() => {
    localStorage.clear();
    stubMatchMedia(false);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('AppearanceSection', () => {
    it('reflects the saved mode and marks the inactive slot', () => {
        seed({ themeMode: 'dark' });
        renderSection();
        expect(
            screen
                .getByRole('button', { name: 'profile.themeModeDark' })
                .getAttribute('aria-pressed')
        ).toBe('true');
        expect(
            within(slot('profile.lightTheme')).getByText(
                'profile.slotInactiveHint'
            )
        ).toBeTruthy();
        expect(
            within(slot('profile.darkTheme')).queryByText(
                'profile.slotInactiveHint'
            )
        ).toBeNull();
    });

    it('lists only light themes in the light slot, grouped by family', () => {
        renderSection();
        const light = slot('profile.lightTheme');
        expect(
            within(light)
                .getAllByRole('radio')
                .map((r) => r.closest('label')?.textContent)
        ).toEqual(LIGHT_THEME_IDS.map(shownName));
        const families = within(light)
            .getAllByRole('group')
            .map((g) => g.getAttribute('aria-labelledby'))
            .map((id) => document.getElementById(id!)?.textContent);
        expect(families).toEqual([
            'Quizaroni',
            'Catppuccin',
            'Gruvbox',
            'Rosé Pine',
            'Solarized',
            'themes.familyAccessibility',
        ]);
        // Both slots have a Catppuccin group, so scope to the light slot.
        const catppuccin = within(light).getByRole('group', {
            name: 'Catppuccin',
        });
        expect(
            within(catppuccin).getByRole('radio', { name: 'Catppuccin Latte' })
        ).toBeTruthy();
        expect(
            within(light).queryByRole('radio', { name: 'Catppuccin Mocha' })
        ).toBeNull();
    });

    it('cards are radios with accessible names', () => {
        renderSection();
        const radios = within(slot('profile.darkTheme')).getAllByRole(
            'radio'
        ) as HTMLInputElement[];
        expect(radios).toHaveLength(DARK_THEME_IDS.length);
        expect(radios.every((r) => r.name === 'theme-dark')).toBe(true);
        const dark = slot('profile.darkTheme');
        expect(
            within(dark).getByRole('radio', { name: 'themes.oledBlack' })
        ).toBeTruthy();
        expect(
            within(dark).getByRole('radio', { name: 'themes.highContrastDark' })
        ).toBeTruthy();
        expect(
            (
                within(dark).getByRole('radio', {
                    name: 'Quizaroni Dark',
                }) as HTMLInputElement
            ).checked
        ).toBe(true);
    });

    it('selecting a theme applies it and saves lightTheme', () => {
        renderSection();
        const latte = within(slot('profile.lightTheme')).getByRole('radio', {
            name: 'Catppuccin Latte',
        }) as HTMLInputElement;
        fireEvent.click(latte);
        expect(readStoredTheme().prefs.lightTheme).toBe('catppuccin-latte');
        expect(document.documentElement.style.backgroundColor).toBe(
            normColor(THEMES['catppuccin-latte'].tokens.bg)
        );
        expect(latte.checked).toBe(true);
    });

    it('hides the accent row for single-accent themes', () => {
        renderSection();
        expect(
            screen.queryByRole('group', { name: 'profile.accentColor' })
        ).toBeNull();
        fireEvent.click(
            within(slot('profile.darkTheme')).getByRole('radio', {
                name: 'Catppuccin Mocha',
            })
        );
        const accents = within(slot('profile.darkTheme')).getByRole('group', {
            name: 'profile.accentColor',
        });
        expect(within(accents).getAllByRole('radio')).toHaveLength(
            THEMES['catppuccin-mocha'].accents.length
        );
        expect(
            (
                within(accents).getByRole('radio', {
                    name: 'Mauve',
                }) as HTMLInputElement
            ).checked
        ).toBe(true);
    });

    it('an accent pick sends only that entry', () => {
        seed(
            { darkTheme: 'catppuccin-mocha', themeAccents: { nord: 'nord7' } },
            'u1'
        );
        renderSection();
        const accents = within(slot('profile.darkTheme')).getByRole('group', {
            name: 'profile.accentColor',
        });
        fireEvent.click(within(accents).getByRole('radio', { name: 'Pink' }));
        const stored = readStoredTheme();
        expect(stored.sync.pending).toEqual({
            'themeAccents.catppuccin-mocha': 'pink',
        });
        expect(stored.prefs.themeAccents).toEqual({
            nord: 'nord7',
            'catppuccin-mocha': 'pink',
        });
    });
});
