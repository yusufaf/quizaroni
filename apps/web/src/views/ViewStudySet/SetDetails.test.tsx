// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import 'i18n';
import type { Studyset } from 'shared/types';
import SetDetails from './SetDetails';

vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: { user: { username: 'turtles' } } }),
}));
vi.mock('state/api/publicProfileAPI', () => ({
    useOwnPublicProfile: () => ({
        data: { enabled: true, availability: 'ok' },
    }),
}));
vi.mock('views/Textbooks/SetChapterLink', () => ({ default: () => null }));
vi.mock('components/SetCredit/SetCredit', () => ({ default: () => null }));

// An imported set can carry another name than its owner's.
it.each([
    ['turtles', '/u/turtles'],
    ['bob', null],
])('links the author only when it is you (%s)', (username, href) => {
    render(
        <MemoryRouter>
            <SetDetails
                studyset={{ username } as Studyset}
                isLoading={false}
                showAIOff={false}
                onManageLabels={() => {}}
            />
        </MemoryRouter>
    );
    expect(screen.getByText(/Created by/).textContent).toContain(username);
    expect(
        screen.queryByRole('link', { name: username })?.getAttribute('href') ??
            null
    ).toBe(href);
});
