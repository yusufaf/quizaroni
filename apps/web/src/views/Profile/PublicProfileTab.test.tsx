// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryRouter,
    Link,
    Outlet,
    RouterProvider,
} from 'react-router-dom';
import type { OwnPublicProfile } from '@quizaroni/shared-types';
import 'i18n';
import { DEFAULT_USER_DATA } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import PublicProfileTab from './PublicProfileTab';

const state = vi.hoisted(() => ({
    username: 'turtles' as string | null,
    roles: [] as string[],
    sets: [] as unknown[],
}));
const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));
vi.mock('state/api/classesAPI', () => ({
    useClasses: () => ({ data: state.roles.map((role) => ({ role })) }),
}));
vi.mock('state/api/studysetsAPI', () => ({
    useGetAllStudysets: () => ({ data: { studysets: state.sets } }),
}));
vi.mock('./usePresetAvatar', () => ({ usePresetAvatar: () => false }));
vi.mock('./ProfilePictureDialog', () => ({ default: () => null }));

const set = (id: string, title: string, publiclyViewable: boolean) => ({
    studysetUUID: id,
    title,
    metadata: { publiclyViewable },
});
const PROFILE: OwnPublicProfile = {
    about: 'I make sets.',
    favoriteSubject: 'science',
    favoritePasta: 'fusilli',
    pinnedSets: ['s1'],
    availability: 'ok',
    enabled: false,
    everEnabled: false,
};

let server: OwnPublicProfile;
let calls: { method: string; path: string; body: unknown }[];
let refuse: number | null;

beforeEach(() => {
    state.username = 'turtles';
    state.roles = [];
    state.sets = [
        set('s1', 'Cells', true),
        set('s2', 'Rivers', true),
        set('s3', 'Diary', false),
    ];
    server = PROFILE;
    calls = [];
    refuse = null;
    vi.clearAllMocks();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit = {}) => {
            const path = new URL(input, 'http://h').pathname;
            const method = init.method ?? 'GET';
            if (method !== 'GET') {
                const body = JSON.parse(String(init.body));
                calls.push({ method, path, body });
                if (refuse) {
                    return new Response('{}', { status: refuse });
                }
                server = {
                    ...server,
                    ...body,
                    ...(path.endsWith('/turn-on') && {
                        enabled: true,
                        everEnabled: true,
                    }),
                    ...(path.endsWith('/turn-off') && { enabled: false }),
                };
            }
            return new Response(JSON.stringify({ profile: server }), {
                headers: { 'Content-Type': 'application/json' },
            });
        })
    );
});
afterEach(() => vi.unstubAllGlobals());

const show = async (heading: RegExp | string) => {
    const user = { ...DEFAULT_USER_DATA, username: state.username };
    const router = createMemoryRouter(
        [
            {
                path: '/settings',
                element: (
                    <>
                        <Link to="/settings?tab=JSON">other tab</Link>
                        <Outlet />
                        <PublicProfileTab userData={user} />
                    </>
                ),
            },
        ],
        { initialEntries: ['/settings?tab=PublicProfile'] }
    );
    render(
        <ThemeProvider theme={createLightTheme()}>
            <QueryClientProvider client={new QueryClient()}>
                <RouterProvider router={router} />
            </QueryClientProvider>
        </ThemeProvider>
    );
    await screen.findByRole('heading', { level: 2, name: heading });
    return router;
};
const button = (name: string) => screen.getByRole('button', { name });
const about = () => screen.getByRole('textbox', { name: 'About me' });
const type = (text: string) =>
    fireEvent.change(about(), { target: { value: text } });

describe('while it is off', () => {
    it('goes public with what is on screen, in one step', async () => {
        await show('Your public profile is off');
        type('New text');
        fireEvent.click(screen.getByRole('radio', { name: 'Penne' }));
        fireEvent.click(button('Save and make public'));
        const heading = await screen.findByRole('heading', {
            name: 'Your public profile is on',
        });
        expect(calls).toEqual([
            {
                method: 'POST',
                path: '/api/public-profile/turn-on',
                body: {
                    about: 'New text',
                    favoriteSubject: 'science',
                    favoritePasta: 'penne',
                    pinnedSets: ['s1'],
                },
            },
        ]);
        await waitFor(() => expect(document.activeElement).toBe(heading));
        expect(
            screen.getByRole('link', { name: 'View profile' })
        ).toHaveProperty('pathname', '/u/turtles');
    });

    it('can be saved without going public', async () => {
        await show('Your public profile is off');
        type('Later');
        fireEvent.click(button('Save, keep it off'));
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        expect(calls[0]).toMatchObject({
            method: 'PUT',
            path: '/api/public-profile',
        });
        expect(
            screen.getByRole('heading', { name: 'Your public profile is off' })
        ).toBeTruthy();
    });

    it.each([
        ['me@example.com', 'Remove the email address.'],
        ['see example.com', 'Remove the link.'],
        ['x'.repeat(161), 'Use 160 characters or fewer.'],
    ])('sends nothing for %s', async (text, message) => {
        await show('Your public profile is off');
        type(text);
        fireEvent.click(button('Save and make public'));
        expect(screen.getByText(message)).toBeTruthy();
        expect(document.activeElement).toBe(about());
        expect(about().getAttribute('aria-invalid')).toBe('true');
        expect(calls).toEqual([]);
    });

    it('keeps the text when saving fails', async () => {
        refuse = 500;
        await show('Your public profile is off');
        type('Keep me');
        fireEvent.click(button('Save and make public'));
        await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
        expect((about() as HTMLTextAreaElement).value).toBe('Keep me');
    });
});

describe('while it is on', () => {
    beforeEach(() => {
        server = { ...PROFILE, enabled: true, everEnabled: true };
    });

    it('turns off at once, whatever is in the form', async () => {
        await show('Your public profile is on');
        type('see example.com');
        fireEvent.click(button('Turn off public profile'));
        const heading = await screen.findByRole('heading', {
            name: 'Your public profile is off',
        });
        expect(calls).toEqual([
            {
                method: 'POST',
                path: '/api/public-profile/turn-off',
                body: {},
            },
        ]);
        await waitFor(() => expect(document.activeElement).toBe(heading));
        expect((about() as HTMLTextAreaElement).value).toBe('see example.com');
    });

    it('asks before another tab drops unsaved text, and not after saving', async () => {
        const router = await show('Your public profile is on');
        const leave = () =>
            fireEvent.click(screen.getByRole('link', { name: 'other tab' }));
        type('Unsaved');
        leave();
        expect(await screen.findByRole('dialog')).toBeTruthy();
        expect(router.state.location.search).toBe('?tab=PublicProfile');
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        fireEvent.click(button('Save changes'));
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        leave();
        await waitFor(() =>
            expect(router.state.location.search).toBe('?tab=JSON')
        );
    });
});

it('asks for a username first, and has no way to go public without one', async () => {
    state.username = null;
    server = { ...PROFILE, availability: 'needs_username' };
    await show('Choose a username first');
    expect(screen.getByText(/the 2 sets you already made public/)).toBeTruthy();
    expect(screen.queryByText('Save and make public')).toBeNull();
    expect(button('Save')).toBeTruthy();
    fireEvent.click(button('Choose a username'));
    expect(
        screen.getByRole('dialog', { name: 'Choose a username' })
    ).toBeTruthy();
});

it('can still be edited after it was taken down', async () => {
    server = { ...PROFILE, availability: 'taken_down', enabled: true };
    await show('Your public profile was taken down');
    expect(screen.queryByRole('link', { name: 'View profile' })).toBeNull();
    expect(button('Save changes')).toBeTruthy();
});

it.each([
    ['made_by_teacher', /A teacher made this account/],
    ['teachers_only', /only teachers can have one/],
] as const)('says why there is no profile (%s)', async (availability, why) => {
    server = { ...PROFILE, availability };
    await show("You can't have a public profile");
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
});

describe('who can see what', () => {
    const TEACHER = /^Students in your classes see/;
    const STUDENT = /^Your teachers can see/;

    it.each([
        [[], null],
        [['student'], STUDENT],
        [['owner', 'student'], TEACHER],
        [['co_teacher'], TEACHER],
    ] as const)('class roles %j', async (roles, line) => {
        state.roles = [...roles];
        await show('Your public profile is off');
        for (const text of [TEACHER, STUDENT]) {
            expect(screen.queryByText(text) !== null).toBe(text === line);
        }
    });

    it('counts the sets that show and the ones that stay out', async () => {
        await show('Your public profile is off');
        expect(
            screen.getByText('All 2 of your public sets, in one list')
        ).toBeTruthy();
        expect(screen.getByText(/or your 1 other set\./)).toBeTruthy();
    });
});
