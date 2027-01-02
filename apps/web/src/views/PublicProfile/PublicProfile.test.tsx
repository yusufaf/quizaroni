// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ExploreSetSummary, PublicProfile } from '@quizaroni/shared-types';
import 'i18n';
import { createLightTheme } from 'shared/theme/themes';
import PublicProfilePage from './PublicProfile';

const auth = vi.hoisted(() => ({
    isAuthenticated: true,
    user: { data: undefined, isLoading: false } as {
        data?: { user: { username?: string } };
        isLoading: boolean;
    },
}));
const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));
vi.mock('shared/auth/useAuth', () => ({ useAuth: () => auth }));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => auth.user,
    useUpdateUserMetadata: () => ({}),
}));

const set = (n: number): ExploreSetSummary => ({
    studysetUUID: `11111111-1111-4111-8111-00000000000${n}`,
    title: `Set ${n}`,
    description: '',
    subject: 'science',
    termCount: 23,
    previews: Array.from({ length: 5 }, (_, i) => ({
        term: `Term ${n}.${i}`,
        definition: 'x',
    })),
    username: 'Turtles',
    publishedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
});
const PROFILE: PublicProfile = {
    username: 'Turtles',
    hasAvatar: true,
    about: 'I make sets.',
    favoriteSubject: 'social-sciences',
    favoritePasta: 'farfalle',
    setCount: 3,
    pinnedSets: [set(1)],
};

type Answer = { status?: number; body?: unknown };
let answers: Record<string, Answer>;
let sent: { url: string; body: unknown }[];

beforeEach(() => {
    auth.isAuthenticated = true;
    auth.user = { data: { user: { username: 'reader' } }, isLoading: false };
    answers = {
        '/api/public/profiles/turtles': { body: { profile: PROFILE } },
        '/api/public/profiles/turtles/sets': {
            body: { items: [set(2), set(3)], nextCursor: null, total: 2 },
        },
        '/api/reports/profile': { body: { status: 'reported' } },
    };
    sent = [];
    vi.clearAllMocks();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit = {}) => {
            const pathname = new URL(input, 'http://h').pathname.toLowerCase();
            if (init.method === 'POST') {
                sent.push({
                    url: pathname,
                    body: JSON.parse(String(init.body)),
                });
            }
            const { status = 200, body = {} } = answers[pathname] ?? {
                status: 404,
            };
            return new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            });
        })
    );
});
afterEach(() => vi.unstubAllGlobals());

const tree = (client: QueryClient) => (
    <ThemeProvider theme={createLightTheme()}>
        <QueryClientProvider client={client}>
            <MemoryRouter initialEntries={['/u/turtles']}>
                <Routes>
                    <Route
                        path="/u/:username"
                        element={<PublicProfilePage />}
                    />
                    <Route path="/login" element="login page" />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>
    </ThemeProvider>
);
const show = () => render(tree(new QueryClient()));
const title = (name: string | RegExp) =>
    screen.findByRole('heading', { level: 1, name });

describe('a public profile', () => {
    it('shows who it is, the trophy case and the other sets', async () => {
        show();
        await title('Turtles');
        expect(screen.getByText('I make sets.')).toBeTruthy();
        expect(screen.getByText('Farfalle')).toBeTruthy();
        const trophies = screen.getByRole('region', { name: 'Trophy case' });
        expect(within(trophies).getByText('Picked by Turtles')).toBeTruthy();
        expect(
            within(trophies).getByRole('list', {
                name: 'Preview, 2 of 23 terms',
            })
        ).toBeTruthy();
        const more = screen.getByRole('region', { name: 'More public sets' });
        expect(
            (await within(more).findAllByRole('link')).map((l) => l.textContent)
        ).toEqual(['Set 2', 'Set 3']);
        // The author is on the page already, and a set is reported from its own.
        expect(within(more).queryByText(/@Turtles/)).toBeNull();
        expect(screen.queryByRole('button', { name: /report/i })).toBeNull();
    });

    it('with no trophy case and few sets, shows more of each', async () => {
        answers['/api/public/profiles/turtles'] = {
            body: { profile: { ...PROFILE, pinnedSets: [], setCount: 2 } },
        };
        show();
        const all = await screen.findByRole('region', { name: 'Public sets' });
        expect(
            await within(all).findAllByRole('list', {
                name: 'Preview, 5 of 23 terms',
            })
        ).toHaveLength(2);
        expect(screen.queryByText('Trophy case')).toBeNull();
    });

    it('says so when there are no sets', async () => {
        answers['/api/public/profiles/turtles'] = {
            body: { profile: { ...PROFILE, pinnedSets: [], setCount: 0 } },
        };
        answers['/api/public/profiles/turtles/sets'] = {
            body: { items: [], nextCursor: null, total: 0 },
        };
        show();
        expect(
            await screen.findByText('Turtles has no public sets right now.')
        ).toBeTruthy();
    });

    it('copies its address', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true,
        });
        show();
        await title('Turtles');
        fireEvent.click(screen.getByRole('button', { name: 'Share' }));
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        expect(writeText).toHaveBeenCalledWith(
            `${window.location.origin}/u/Turtles`
        );
    });

    it('can be reported, and focus returns to the menu', async () => {
        show();
        await title('Turtles');
        const menu = screen.getByRole('button', { name: 'More options' });
        fireEvent.click(menu);
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'Report this profile' })
        );
        const dialog = await screen.findByRole('dialog', {
            name: 'Report this profile',
        });
        fireEvent.click(within(dialog).getAllByRole('radio')[0]!);
        fireEvent.click(
            within(dialog).getByRole('button', { name: 'Send report' })
        );
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        expect(sent).toEqual([
            {
                url: '/api/reports/profile',
                body: expect.objectContaining({ username: 'Turtles' }),
            },
        ]);
        await waitFor(() => expect(document.activeElement).toBe(menu));
    });

    it('sends someone signed out to sign in before reporting', async () => {
        auth.isAuthenticated = false;
        auth.user = { isLoading: false };
        show();
        await title('Turtles');
        fireEvent.click(screen.getByRole('button', { name: 'More options' }));
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'Report this profile' })
        );
        expect(await screen.findByText('login page')).toBeTruthy();
    });
});

describe('your own profile', () => {
    beforeEach(() => {
        auth.user = {
            data: { user: { username: 'turtles' } },
            isLoading: false,
        };
    });

    it('can be edited, not reported', async () => {
        show();
        await title('Turtles');
        expect(
            screen.getByRole('link', { name: 'Edit profile' })
        ).toHaveProperty('search', '?tab=PublicProfile');
        expect(
            screen.queryByRole('button', { name: 'More options' })
        ).toBeNull();
    });

    const own = (availability: string) => ({
        body: {
            profile: {
                about: '',
                favoriteSubject: null,
                favoritePasta: null,
                pinnedSets: [],
                enabled: false,
                everEnabled: false,
                availability,
            },
        },
    });

    it.each([
        ['ok', 'Your public profile is off'],
        ['taken_down', 'Your public profile was taken down'],
        ['teachers_only', "You can't have a public profile"],
        ['made_by_teacher', "You can't have a public profile"],
        ['server_off', "This profile isn't available"],
    ])('says why it is not there (%s)', async (availability, heading) => {
        answers['/api/public/profiles/turtles'] = { status: 404 };
        answers['/api/public-profile'] = own(availability);
        show();
        expect(await title(heading)).toBeTruthy();
    });
});

describe('a profile that is not there', () => {
    beforeEach(() => {
        answers['/api/public/profiles/turtles'] = { status: 404 };
        answers['/api/public/profiles/turtles/sets'] = { status: 404 };
    });

    it('looks the same whatever the reason', async () => {
        show();
        expect(await title("This profile isn't available")).toBeTruthy();
        expect(fetch).not.toHaveBeenCalledWith(
            expect.stringMatching(/public-profile$/),
            expect.anything()
        );
    });

    it('goes away for someone who already had it open', async () => {
        const client = new QueryClient();
        client.setQueryData(['public-profile', 'turtles'], PROFILE);
        render(tree(client));
        expect(await title("This profile isn't available")).toBeTruthy();
        expect(screen.queryByText('I make sets.')).toBeNull();
    });

    it('names the browser tab, also while it loads', async () => {
        show();
        expect(document.title).toBe('Quizaroni | turtles');
        await title("This profile isn't available");
        expect(document.title).toBe("Quizaroni | This profile isn't available");
    });

    it('waits to know whose it is before saying so', async () => {
        auth.user = { isLoading: true };
        show();
        await waitFor(() => expect(fetch).toHaveBeenCalled());
        expect(screen.getByRole('status').textContent).toBe('Loading profile…');
        expect(screen.queryByRole('heading')).toBeNull();
    });
});

it('offers to try again when it cannot be loaded', async () => {
    answers['/api/public/profiles/turtles'] = { status: 400 };
    render(
        tree(
            new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
        )
    );
    expect(await screen.findByText("Couldn't load this profile.")).toBeTruthy();
});
