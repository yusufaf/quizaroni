// @vitest-environment jsdom
import { ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { createLightTheme } from 'shared/theme/themes';
import { expect, it, vi } from 'vite-plus/test';
import StudysetSettings from './StudysetSettings';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: { setting?: string }) =>
            options?.setting ? `About ${options.setting}` : key,
    }),
}));
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutate: vi.fn() }),
}));

it('explains each setting without changing the name of its group', () => {
    render(
        <ThemeProvider theme={createLightTheme()}>
            <StudysetSettings open onClose={vi.fn()} studyset={undefined} />
        </ThemeProvider>
    );

    for (const [setting, role] of [
        ['terminology', 'radiogroup'],
        ['labelTerminology', 'radiogroup'],
        ['showCardCount', 'group'],
        ['showCardIndex', 'group'],
        ['notesDrawerAlignment', 'group'],
        ['notesDrawerInitialAppearance', 'group'],
    ] as const) {
        const name = `studysetSettings.${setting}`;
        expect(screen.getByRole(role, { name })).toBeTruthy();
        const help = screen.getByRole('button', { name: `About ${name}` });
        const id = help.getAttribute('aria-describedby')!;
        expect(document.getElementById(id)!.textContent).toBe(
            `studysetSettings.help.${setting}`
        );
    }
    expect(screen.getAllByRole('button', { name: /^About / })).toHaveLength(6);
});
