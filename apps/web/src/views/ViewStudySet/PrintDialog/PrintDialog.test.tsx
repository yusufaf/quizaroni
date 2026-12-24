// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PrintConfig, Studyset } from 'shared/types';
import PrintDialog from './PrintDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
const updateStudyset = vi.hoisted(() => vi.fn());
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutate: updateStudyset }),
}));
vi.mock('./PrintPreview', () => ({ default: () => null }));

const printConfig: PrintConfig = {
    layout: 'grid',
    includeNotes: false,
    includeFiles: true,
    includeCategories: true,
    showColors: true,
    importantOnly: false,
};
const loadedSet = {
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    title: 'Set',
    cards: [],
    metadata: { printConfig },
} as unknown as Studyset;

const isPressed = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');

// The set's page mounts the dialog before the set has loaded.
const openAfterLoad = () => {
    const dialog = (open: boolean, studyset: Studyset) => (
        <ThemeProvider theme={createTheme()}>
            <PrintDialog open={open} onClose={vi.fn()} studyset={studyset} />
        </ThemeProvider>
    );
    const { rerender } = render(dialog(false, {} as Studyset));
    rerender(dialog(true, loadedSet));
};

describe('PrintDialog', () => {
    beforeEach(() => updateStudyset.mockClear());

    it('opens with the saved options of a set that loaded after it (#197)', () => {
        openAfterLoad();

        expect(isPressed('grid layout')).toBe('true');
        expect(isPressed('exclude notes')).toBe('true');
    });

    it('saves a change on top of the saved options', () => {
        openAfterLoad();
        fireEvent.click(screen.getByRole('button', { name: 'list layout' }));

        expect(isPressed('list layout')).toBe('true');
        expect(updateStudyset).toHaveBeenCalledWith(
            expect.objectContaining({
                updates: { printConfig: { ...printConfig, layout: 'list' } },
            })
        );
    });

    it('ignores a click on the option already selected', () => {
        openAfterLoad();
        fireEvent.click(screen.getByRole('button', { name: 'grid layout' }));

        expect(isPressed('grid layout')).toBe('true');
        expect(updateStudyset).not.toHaveBeenCalled();
    });
});
