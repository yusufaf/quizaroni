// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import Profile from './Profile';

const ai = vi.hoisted(() => ({
    enabled: vi.fn<() => boolean | undefined>(),
}));
const profile = vi.hoisted(() => ({
    current: {} as { data?: { availability: string }; isError?: boolean },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('state/api/aiAPI', () => ({ useAIChatEnabled: ai.enabled }));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));
vi.mock('state/api/publicProfileAPI', () => ({
    useOwnPublicProfile: () => profile.current,
}));
vi.mock('./PublicProfileTab', () => ({
    default: () => <div>public profile panel</div>,
}));
vi.mock('./ProfileCard', () => ({ default: () => null }));
vi.mock('./CustomizationTab', () => ({
    default: () => <div>customization panel</div>,
}));
vi.mock('./AchievementsTab', () => ({ default: () => null }));
vi.mock('./AccessibilityTab', () => ({ default: () => null }));
vi.mock('./AccountTab', () => ({ default: () => null }));
vi.mock('./JsonSettingsTab', () => ({ default: () => null }));
vi.mock('./AISettingsTab', () => ({ default: () => <div>ai panel</div> }));

const Location = () => <div data-testid="search">{useLocation().search}</div>;

const tree = (tab = 'AI') => (
    <MemoryRouter initialEntries={[`/settings?tab=${tab}`]}>
        <Routes>
            <Route
                path="/settings"
                element={
                    <>
                        <Profile />
                        <Location />
                    </>
                }
            />
        </Routes>
    </MemoryRouter>
);

const search = () => screen.getByTestId('search').textContent;

beforeEach(() => {
    profile.current = { data: { availability: 'server_off' } };
});

it('Settings has one h1', () => {
    ai.enabled.mockReturnValue(false);
    render(tree());
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s.map((h) => h.textContent)).toEqual(['pageTitles.settings']);
});

describe('Profile AI tab', () => {
    it('is shown and selectable when AI chat is on', () => {
        ai.enabled.mockReturnValue(true);
        render(tree());
        expect(screen.getByRole('tab', { name: 'AI Settings' })).toBeTruthy();
        expect(screen.getByText('ai panel')).toBeTruthy();
        expect(search()).toBe('?tab=AI');
    });

    it('is hidden when AI chat is off, and ?tab=AI falls back', async () => {
        ai.enabled.mockReturnValue(false);
        render(tree());
        expect(screen.queryByRole('tab', { name: 'AI Settings' })).toBeNull();
        expect(screen.queryByText('ai panel')).toBeNull();
        expect(screen.getByText('customization panel')).toBeTruthy();
        await waitFor(() => expect(search()).toBe('?tab=Customization'));
    });

    it('keeps ?tab=AI while the status loads, then opens it', async () => {
        ai.enabled.mockReturnValue(undefined);
        const { rerender } = render(tree());
        expect(screen.queryByRole('tab', { name: 'AI Settings' })).toBeNull();
        expect(search()).toBe('?tab=AI');

        ai.enabled.mockReturnValue(true);
        rerender(tree());
        await waitFor(() => expect(screen.getByText('ai panel')).toBeTruthy());
        expect(search()).toBe('?tab=AI');
    });
});

describe('Public Profile tab', () => {
    const tab = () =>
        screen.queryByRole('tab', { name: 'publicProfile:settings.tab' });

    beforeEach(() => {
        ai.enabled.mockReturnValue(false);
    });

    it.each(['ok', 'taken_down', 'teachers_only', 'needs_username'])(
        'is there when the server allows profiles (%s)',
        (availability) => {
            profile.current = { data: { availability } };
            render(tree('PublicProfile'));
            expect(tab()).toBeTruthy();
            expect(screen.getByText('public profile panel')).toBeTruthy();
        }
    );

    it('is gone when the server has them off, and its link falls back', async () => {
        render(tree('PublicProfile'));
        expect(tab()).toBeNull();
        await waitFor(() => expect(search()).toBe('?tab=Customization'));
    });

    it('keeps its link while the answer loads', () => {
        profile.current = {};
        render(tree('PublicProfile'));
        expect(tab()).toBeNull();
        expect(search()).toBe('?tab=PublicProfile');
    });
});
