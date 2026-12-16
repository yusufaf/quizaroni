// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import SaveAnnouncement from './SaveAnnouncement';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

let state: unknown;
const StateProbe = () => {
    state = useLocation().state;
    return null;
};

const renderAt = (entryState: unknown) =>
    render(
        <MemoryRouter
            initialEntries={[{ pathname: '/view/set-1', state: entryState }]}
        >
            <SaveAnnouncement />
            <StateProbe />
        </MemoryRouter>
    );

describe('SaveAnnouncement (#555)', () => {
    afterEach(cleanup);

    it('announces a save after the region mounts, then drops the flag', async () => {
        renderAt({ saved: true, classId: 'c1' });
        const region = screen.getByRole('status');
        expect(await screen.findByText('viewStudySet.saved')).toBe(region);
        expect(state).toEqual({ classId: 'c1' });
    });

    it('adds no status region on an ordinary visit', () => {
        renderAt(null);
        expect(screen.queryByRole('status')).toBeNull();
    });
});
