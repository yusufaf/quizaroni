// @vitest-environment jsdom
import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createLightTheme } from 'shared/theme/themes';
import type { Studyset } from 'shared/types';
import { expect, it, vi } from 'vite-plus/test';
import StudysetSettings from './StudysetSettings';

const mutate = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: { setting?: string }) =>
            options?.setting ? `About ${options.setting}` : key,
    }),
}));
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutate }),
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
    expect(screen.getAllByRole('button', { name: /^About / })).toHaveLength(9);
});

it.each([
    ['textColor', 'textColorVisible'],
    ['backgroundColor', 'backgroundColorVisible'],
    ['contentOnly', 'contentOnly'],
])('%s is off until turned on here', (label, field) => {
    mutate.mockClear();
    render(
        <ThemeProvider theme={createLightTheme()}>
            <StudysetSettings
                open
                onClose={vi.fn()}
                studyset={{ studysetUUID: 'set-1' } as Studyset}
            />
        </ThemeProvider>
    );
    const name = `viewStudySet.${label}`;
    const group = within(screen.getByRole('group', { name }));
    const help = screen.getByRole('button', { name: `About ${name}` });
    expect(
        document.getElementById(help.getAttribute('aria-describedby')!)!
            .textContent
    ).toBe(`${name}Description`);
    expect(
        group
            .getByRole('button', { name: 'status.disabled' })
            .getAttribute('aria-pressed')
    ).toBe('true');

    fireEvent.click(group.getByRole('button', { name: 'status.enabled' }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
        studysetUUID: 'set-1',
        updates: { [field]: true },
        isMetadataUpdate: true,
    });
});
