// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import type { ComponentProps } from 'react';
import { createLightTheme } from 'shared/theme/themes';
import StudyModesGrid from './StudyModesGrid';

const navigate = vi.fn();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigate,
    Link: () => null,
    NavLink: () => null,
}));
vi.mock('shared/hooks/useDueCount', () => ({
    useDueCount: () => ({ count: 0 }),
}));

const SET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const renderGrid = (props: ComponentProps<typeof StudyModesGrid>) =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <StudyModesGrid {...props} />
        </ThemeProvider>
    );

describe('StudyModesGrid card filter (#424)', () => {
    beforeEach(() => {
        cleanup();
        navigate.mockClear();
    });

    it('opens a mode with the set page subset and says so', () => {
        renderGrid({
            studysetUUID: SET,
            cardCount: 3,
            cardFilter: { kind: 'starred' },
        });
        fireEvent.click(screen.getByText('modes.flashcards.title'));
        expect(navigate).toHaveBeenCalledWith(
            `/study/${SET}/flashcards?cards=starred`
        );
        expect(screen.getByText('scope.starred')).toBeTruthy();
    });

    it('opens a mode with the whole set and no caption by default', () => {
        renderGrid({ studysetUUID: SET, cardCount: 3 });
        fireEvent.click(screen.getByText('modes.matching.title'));
        expect(navigate).toHaveBeenCalledWith(`/study/${SET}/matching`);
        expect(screen.queryByText(/^scope\./)).toBeNull();
    });
});
