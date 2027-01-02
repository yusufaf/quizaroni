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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import type { AdminUser } from 'state/api/adminAPI';
import UsersSection from './UsersSection';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
        i18n: { language: 'en' },
    }),
}));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'a1', email: 'admin@example.com' } }),
}));

vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

const startSocialSignIn = vi.hoisted(() => vi.fn());
vi.mock('shared/auth/session/sessionClient', async (original) => ({
    ...(await original<object>()),
    startSocialSignIn,
}));

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const person = (id: string, o: Partial<AdminUser> = {}): AdminUser => ({
    id,
    name: id,
    username: null,
    email: `${id}@example.com`,
    role: 'user',
    joinedAt: '2026-11-14T10:00:00.000Z',
    methods: ['password'],
    studysets: 2,
    listedSets: 0,
    bannedAt: null,
    profileTakenDown: false,
    ...o,
});

const INFO = {
    name: 'Bea',
    username: 'bea',
    email: 'bea@example.com',
    studysets: 3,
    publishedStudysets: 1,
    handedOverStudysets: 0,
    ownedClasses: 0,
    classStudents: 0,
    reauth: 'password',
    recentSignInSecondsLeft: 0,
    providers: [] as string[],
};

const BEA = person('u-bea', { name: 'Bea', username: 'bea' });
const DELETE_BEA = 'users.deleteFor:{"target":"Bea (@bea)"}';

const fetchMock = vi.fn<typeof fetch>();

const routeFetch = (
    o: {
        users?: (params: URLSearchParams) => Response;
        info?: () => Response;
        remove?: () => Response;
        ban?: () => Response;
        unban?: () => Response;
        allowProfile?: () => Response;
        removeUsername?: () => Response;
        providers?: string[];
    } = {}
) =>
    fetchMock.mockImplementation(async (input) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname === '/api/admin/users') {
            return (
                o.users?.(url.searchParams) ?? json({ users: [BEA], total: 1 })
            );
        }
        if (url.pathname === '/api/admin/users/u-bea/deletion') {
            return o.info?.() ?? json(INFO);
        }
        if (url.pathname === '/api/admin/users/u-bea/delete') {
            return o.remove?.() ?? json({ status: 'deleted' });
        }
        if (url.pathname === '/api/admin/users/u-bea/ban') {
            return o.ban?.() ?? json({ status: 'banned', hidden: 0 });
        }
        if (url.pathname === '/api/admin/users/u-bea/allow-profile') {
            return o.allowProfile?.() ?? json({ status: 'allowed' });
        }
        if (
            url.pathname === '/api/admin/profile-reports/u-bea/remove-username'
        ) {
            return o.removeUsername?.() ?? json({ status: 'removed' });
        }
        if (url.pathname === '/api/admin/users/u-bea/unban') {
            return o.unban?.() ?? json({ status: 'unbanned' });
        }
        if (url.pathname === '/api/auth/providers') {
            return json({
                providers: o.providers ?? [],
                registrationOpen: true,
                ageCheck: 'off',
            });
        }
        return json({ message: 'Not found' }, 404);
    });

const Where = () => {
    const { pathname, search } = useLocation();
    return <output data-testid="where">{pathname + search}</output>;
};

const renderSection = (url = '/admin') =>
    render(
        <QueryClientProvider
            client={
                new QueryClient({
                    defaultOptions: { queries: { retry: false } },
                })
            }
        >
            <MemoryRouter initialEntries={[url]}>
                <UsersSection />
                <Where />
            </MemoryRouter>
        </QueryClientProvider>
    );

const bodiesTo = (path: string) =>
    fetchMock.mock.calls
        .filter(([url]) => String(url).endsWith(path))
        .map(([, init]) => JSON.parse(String(init?.body)));
const deleteBodies = () => bodiesTo('/delete');

const openDialog = async () => {
    fireEvent.click(await screen.findByRole('button', { name: DELETE_BEA }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('users.dialog.intro');
    return dialog;
};

const passwordField = (dialog: HTMLElement) =>
    within(dialog).getByLabelText(
        'users.dialog.passwordLabel'
    ) as HTMLInputElement;

const submit = (dialog: HTMLElement) =>
    fireEvent.click(
        within(dialog).getByRole('button', { name: 'users.delete' })
    );

beforeEach(() => {
    fetchMock.mockReset();
    startSocialSignIn.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('user list', () => {
    it('shows each user, and no delete button for admins', async () => {
        routeFetch({
            users: () =>
                json({
                    users: [
                        {
                            ...BEA,
                            methods: ['google', 'oidc', 'from-the-future'],
                            listedSets: 1,
                        },
                        person('boss', { role: 'admin' }),
                        person('pupil', { email: null }),
                    ],
                    total: 3,
                }),
        });
        renderSection();
        expect(await screen.findByText('Bea (@bea)')).toBeTruthy();
        const details = screen.getByText(/bea@example\.com/).textContent;
        expect(details).toContain('users.methods.google');
        expect(details).toContain('users.methods.oidc');
        expect(details).not.toContain('future');
        expect(details).toContain('users.sets:{"count":2}');
        expect(details).toContain('users.publicSets:{"total":1}');
        expect(screen.getByText('users.admin')).toBeTruthy();
        expect(
            screen
                .getAllByRole('button', { name: /^users\.deleteFor/ })
                .map((b) => b.getAttribute('aria-label'))
        ).toEqual([DELETE_BEA, 'users.deleteFor:{"target":"pupil"}']);
    });

    it('searches after a pause, announces the result and keeps it out of the URL', async () => {
        routeFetch({
            users: (params) =>
                params.get('q')
                    ? json({ users: [], total: 0 })
                    : json({ users: [BEA], total: 1 }),
        });
        renderSection();
        await screen.findByText('Bea (@bea)');
        fireEvent.change(screen.getByLabelText('users.search'), {
            target: { value: ' zoe@x.test ' },
        });
        await waitFor(() =>
            expect(
                screen
                    .getAllByRole('status')
                    .some(
                        (s) =>
                            s.textContent ===
                            'users.empty:{"query":"zoe@x.test"}'
                    )
            ).toBe(true)
        );
        expect(screen.queryByText('Bea (@bea)')).toBeNull();
        expect(screen.getByTestId('where').textContent).toBe('/admin');
        fireEvent.click(
            screen.getByRole('button', { name: 'explore:search.clear' })
        );
        expect(await screen.findByText('Bea (@bea)')).toBeTruthy();
        expect(document.activeElement).toBe(
            screen.getByLabelText('users.search')
        );
    });

    it('loads more and moves focus to the first new user', async () => {
        routeFetch({
            users: (params) =>
                params.get('cursor') === 'c1'
                    ? json({ users: [person('next')], total: 2 })
                    : json({ users: [BEA], total: 2, nextCursor: 'c1' }),
        });
        renderSection();
        fireEvent.click(
            await screen.findByRole('button', {
                name: 'explore:community.loadMore',
            })
        );
        const added = await screen.findByRole('heading', { name: 'next' });
        await waitFor(() => expect(document.activeElement).toBe(added));
        expect(
            screen.queryByRole('button', { name: 'explore:community.loadMore' })
        ).toBeNull();
    });

    it('keeps the list and offers another try when more cannot load', async () => {
        routeFetch({
            users: (params) =>
                params.get('cursor')
                    ? json({}, 500)
                    : json({ users: [BEA], total: 2, nextCursor: 'c1' }),
        });
        renderSection();
        const more = await screen.findByRole('button', {
            name: 'explore:community.loadMore',
        });
        fireEvent.click(more);
        expect(
            (await screen.findAllByText('users.loadMoreFailed')).length
        ).toBeGreaterThan(0);
        expect(screen.getByText('Bea (@bea)')).toBeTruthy();
        expect(more.isConnected).toBe(true);
    });

    it('offers a retry when the list cannot load', async () => {
        let fail = true;
        routeFetch({
            users: () =>
                fail ? json({}, 500) : json({ users: [BEA], total: 1 }),
        });
        renderSection();
        expect((await screen.findByRole('alert')).textContent).toContain(
            'users.loadFailed'
        );
        fail = false;
        fireEvent.click(
            screen.getByRole('button', { name: 'explore:community.retry' })
        );
        expect(await screen.findByText('Bea (@bea)')).toBeTruthy();
    });
});

describe('deleting a user', () => {
    it('says what goes, then deletes with the admin password', async () => {
        let gone = false;
        routeFetch({
            users: () =>
                gone
                    ? json({ users: [], total: 0 })
                    : json({ users: [BEA], total: 1 }),
            info: () => json({ ...INFO, ownedClasses: 2, classStudents: 31 }),
            remove: () => {
                gone = true;
                return json({ status: 'deleted' });
            },
        });
        renderSection();
        const dialog = await openDialog();
        expect(
            within(dialog).getByRole('heading', {
                name: 'users.dialog.title:{"target":"Bea (@bea)"}',
            })
        ).toBeTruthy();
        expect(
            within(dialog).getByText(
                'users.dialog.classesDeleted:{"classes":2,"students":31}'
            )
        ).toBeTruthy();
        expect(
            dialog.querySelector<HTMLInputElement>(
                'input[autocomplete="username"]'
            )?.value
        ).toBe('admin@example.com');
        const confirm = within(dialog).getByRole('button', {
            name: 'users.delete',
        }) as HTMLButtonElement;
        expect(confirm.disabled).toBe(true);
        fireEvent.change(passwordField(dialog), {
            target: { value: 'admin-pass-1' },
        });
        fireEvent.submit(dialog.querySelector('form')!);
        expect(
            await screen.findByText('users.deleted:{"target":"Bea (@bea)"}')
        ).toBeTruthy();
        expect(deleteBodies()).toEqual([{ password: 'admin-pass-1' }]);
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole('heading', { name: 'users.title' })
            )
        );
        expect(screen.queryByText('Bea (@bea)')).toBeNull();
    });

    it('stays open after a wrong password and returns to the field', async () => {
        routeFetch({
            remove: () => json({ code: 'INVALID_PASSWORD' }, 403),
        });
        renderSection();
        const dialog = await openDialog();
        fireEvent.change(passwordField(dialog), { target: { value: 'nope' } });
        submit(dialog);
        expect(
            await within(dialog).findByText(
                'profile:deleteAccountDialog.errors.wrongPassword'
            )
        ).toBeTruthy();
        await waitFor(() =>
            expect(document.activeElement).toBe(passwordField(dialog))
        );
        expect(passwordField(dialog).value).toBe('');
    });

    it.each([
        [429, {}, 'profile:deleteAccountDialog.errors.rateLimited'],
        [404, {}, 'users.dialog.errors.notFound'],
        [403, { code: 'ADMIN_ACCOUNT' }, 'users.dialog.errors.adminAccount'],
        [500, {}, 'users.dialog.errors.failed'],
    ])('explains a %i', async (status, body, message) => {
        routeFetch({ remove: () => json(body, status) });
        renderSection();
        const dialog = await openDialog();
        fireEvent.change(passwordField(dialog), { target: { value: 'pass' } });
        submit(dialog);
        expect(await within(dialog).findByText(message)).toBeTruthy();
    });

    it('drops a user someone else already deleted', async () => {
        let gone = false;
        routeFetch({
            users: () =>
                gone
                    ? json({ users: [], total: 0 })
                    : json({ users: [BEA], total: 1 }),
            remove: () => {
                gone = true;
                return json({}, 404);
            },
        });
        renderSection();
        const dialog = await openDialog();
        fireEvent.change(passwordField(dialog), { target: { value: 'pass' } });
        submit(dialog);
        await within(dialog).findByText('users.dialog.errors.notFound');
        expect(
            within(dialog).queryByRole('button', { name: 'users.delete' })
        ).toBeNull();
        await waitFor(() =>
            expect(screen.queryByText('Bea (@bea)')).toBeNull()
        );
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'common:buttons.cancel',
            })
        );
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole('heading', { name: 'users.title' })
            )
        );
    });

    it('asks for a password set since the dialog opened', async () => {
        let reauth = 'recent-sign-in';
        routeFetch({
            info: () => json({ ...INFO, reauth, recentSignInSecondsLeft: 60 }),
            remove: () => {
                reauth = 'password';
                return json({ code: 'INVALID_PASSWORD' }, 403);
            },
        });
        renderSection();
        const dialog = await openDialog();
        submit(dialog);
        await waitFor(() =>
            expect(document.activeElement).toBe(passwordField(dialog))
        );
    });

    it('needs no password right after signing in without one', async () => {
        routeFetch({
            info: () =>
                json({
                    ...INFO,
                    reauth: 'recent-sign-in',
                    recentSignInSecondsLeft: 60,
                }),
        });
        renderSection();
        const dialog = await openDialog();
        expect(
            within(dialog).getByText('users.dialog.recentSignIn')
        ).toBeTruthy();
        submit(dialog);
        await screen.findByText('users.deleted:{"target":"Bea (@bea)"}');
        expect(deleteBodies()).toEqual([{}]);
    });

    it('sends an old sign-in to the provider and back to this user', async () => {
        startSocialSignIn.mockRejectedValue(new Error('offline'));
        routeFetch({
            providers: ['google'],
            info: () =>
                json({
                    ...INFO,
                    reauth: 'recent-sign-in',
                    providers: ['google', 'from-the-future'],
                }),
        });
        renderSection();
        const dialog = await openDialog();
        expect(
            within(dialog).queryByRole('button', { name: 'users.delete' })
        ).toBeNull();
        fireEvent.click(
            await within(dialog).findByRole('button', {
                name: /reauthButton/,
            })
        );
        expect(
            await within(dialog).findByText(
                'profile:deleteAccountDialog.errors.reauthFailed'
            )
        ).toBeTruthy();
        expect(startSocialSignIn).toHaveBeenCalledWith({
            provider: 'google',
            callbackURL: '/admin?deleteUser=u-bea',
            errorCallbackURL: '/admin?deleteUser=u-bea',
        });
    });

    it('reopens for the user after a provider sign-in', async () => {
        routeFetch();
        renderSection('/admin?deleteUser=u-bea&error=access_denied');
        const dialog = await screen.findByRole('dialog');
        expect(
            await within(dialog).findByText(
                'profile:deleteAccountDialog.errors.reauthFailed'
            )
        ).toBeTruthy();
        expect(screen.getByTestId('where').textContent).toBe('/admin');
        expect(deleteBodies()).toEqual([]);
    });

    it('returns focus to the button when cancelled', async () => {
        routeFetch();
        renderSection();
        const dialog = await openDialog();
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'common:buttons.cancel',
            })
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole('button', { name: DELETE_BEA })
            )
        );
    });
});

describe('banning a user', () => {
    const BAN_BEA = 'users.banFor:{"target":"Bea (@bea)"}';
    const UNBAN_BEA = 'users.unbanFor:{"target":"Bea (@bea)"}';

    // A server that remembers the ban, as the list is loaded again after it.
    const routeBans = (listedSets: number, banned = false) => {
        const state = { banned };
        routeFetch({
            users: () =>
                json({
                    users: [
                        {
                            ...BEA,
                            listedSets,
                            bannedAt: state.banned
                                ? '2026-12-01T10:00:00.000Z'
                                : null,
                        },
                    ],
                    total: 1,
                }),
            ban: () => {
                state.banned = true;
                return json({ status: 'banned', hidden: listedSets });
            },
            unban: () => {
                state.banned = false;
                return json({ status: 'unbanned' });
            },
        });
    };

    const openBan = async () => {
        fireEvent.click(await screen.findByRole('button', { name: BAN_BEA }));
        return screen.findByRole('dialog');
    };
    const confirmBan = (dialog: HTMLElement) =>
        fireEvent.click(
            within(dialog).getByRole('button', { name: 'users.ban' })
        );

    it('hides public sets by default and leaves focus on the same button', async () => {
        routeBans(3);
        renderSection();
        const dialog = await openBan();
        const box = within(dialog).getByRole('checkbox', {
            name: 'users.banDialog.hideSets:{"total":3}',
        }) as HTMLInputElement;
        expect(box.checked).toBe(true);
        confirmBan(dialog);
        const unban = await screen.findByRole('button', {
            name: UNBAN_BEA,
            hidden: true,
        });
        expect(bodiesTo('/ban')).toEqual([{ hideSets: true }]);
        expect(screen.getByText('users.banned')).toBeTruthy();
        expect(toast.success).toHaveBeenCalledWith(
            'users.bannedDone:{"target":"Bea (@bea)"}'
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(unban));
    });

    it('leaves the sets alone when unticked', async () => {
        routeBans(3);
        renderSection();
        const dialog = await openBan();
        fireEvent.click(within(dialog).getByRole('checkbox'));
        confirmBan(dialog);
        await waitFor(() =>
            expect(bodiesTo('/ban')).toEqual([{ hideSets: false }])
        );
    });

    it('offers to hide sets published since the list loaded', async () => {
        routeBans(0);
        renderSection();
        const dialog = await openBan();
        expect(
            within(dialog).getByRole('checkbox', {
                name: 'users.banDialog.hideAnySets',
            })
        ).toBeTruthy();
        confirmBan(dialog);
        await waitFor(() =>
            expect(bodiesTo('/ban')).toEqual([{ hideSets: true }])
        );
    });

    it.each([
        [500, {}, 'users.banDialog.failed'],
        [403, { code: 'ADMIN_ACCOUNT' }, 'users.dialog.errors.adminAccount'],
    ])('stays open and explains a %i', async (status, body, message) => {
        routeFetch({ ban: () => json(body, status) });
        renderSection();
        const dialog = await openBan();
        confirmBan(dialog);
        expect(await within(dialog).findByText(message)).toBeTruthy();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('unbans without a dialog', async () => {
        routeBans(0, true);
        renderSection();
        const button = await screen.findByRole('button', { name: UNBAN_BEA });
        button.focus();
        fireEvent.click(button);
        expect(await screen.findByRole('button', { name: BAN_BEA })).toBe(
            button
        );
        expect(document.activeElement).toBe(button);
        expect(screen.queryByText('users.banned')).toBeNull();
        expect(toast.success).toHaveBeenCalledWith(
            'users.unbannedDone:{"target":"Bea (@bea)"}'
        );
    });

    it('says when an unban failed', async () => {
        routeFetch({
            users: () =>
                json({
                    users: [{ ...BEA, bannedAt: '2026-12-01T10:00:00.000Z' }],
                    total: 1,
                }),
            unban: () => json({}, 500),
        });
        renderSection();
        fireEvent.click(await screen.findByRole('button', { name: UNBAN_BEA }));
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('users.unbanFailed')
        );
    });

    it('reports on each of two unbans running at once', async () => {
        const bannedAt = '2026-12-01T10:00:00.000Z';
        const release = Promise.withResolvers<void>();
        routeFetch({
            users: () =>
                json({
                    users: [{ ...BEA, bannedAt }, person('cal', { bannedAt })],
                    total: 2,
                }),
        });
        const routed = fetchMock.getMockImplementation()!;
        fetchMock.mockImplementation(async (input, init) => {
            const url = String(input);
            if (url.endsWith('/cal/unban')) return json({ status: 'unbanned' });
            if (!url.endsWith('/u-bea/unban')) return routed(input, init);
            await release.promise;
            return json({}, 500);
        });
        renderSection();
        const first = await screen.findByRole('button', { name: UNBAN_BEA });
        fireEvent.click(first);
        await waitFor(() =>
            expect(first.getAttribute('aria-disabled')).toBe('true')
        );
        fireEvent.click(
            screen.getByRole('button', {
                name: 'users.unbanFor:{"target":"cal (cal@example.com)"}',
            })
        );
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        expect(first.getAttribute('aria-disabled')).toBe('true');
        release.resolve();
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('users.unbanFailed')
        );
    });
});

describe('allowing a profile again', () => {
    const ALLOW_BEA = 'users.allowProfileFor:{"target":"Bea (@bea)"}';
    const allow = () => screen.findByRole('button', { name: ALLOW_BEA });

    it('is offered only where a profile was taken down', async () => {
        routeFetch();
        renderSection();
        await screen.findByRole('button', { name: DELETE_BEA });
        expect(screen.queryByRole('button', { name: ALLOW_BEA })).toBeNull();
        expect(screen.queryByText('users.profileTakenDown')).toBeNull();
    });

    it('brings it back and keeps the focus in the row', async () => {
        let down = true;
        routeFetch({
            users: () =>
                json({ users: [{ ...BEA, profileTakenDown: down }], total: 1 }),
            allowProfile: () => {
                down = false;
                return json({ status: 'allowed' });
            },
        });
        renderSection();
        fireEvent.click(await allow());
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'users.allowProfileDone:{"target":"Bea (@bea)"}'
            )
        );
        await waitFor(() =>
            expect(screen.queryByText('users.profileTakenDown')).toBeNull()
        );
        expect(document.activeElement).toBe(
            screen.getByRole('heading', { name: 'Bea (@bea)' })
        );
    });

    it('is offered for an admin, whose other buttons are not', async () => {
        routeFetch({
            users: () =>
                json({
                    users: [{ ...BEA, role: 'admin', profileTakenDown: true }],
                    total: 1,
                }),
            allowProfile: () => json({}, 500),
        });
        renderSection();
        fireEvent.click(await allow());
        expect(screen.queryByRole('button', { name: DELETE_BEA })).toBeNull();
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('users.allowProfileFailed')
        );
    });
});

describe('removing a username after a takedown', () => {
    const REMOVE_BEA = 'profileReports.removeUsernameFor:{"name":"@bea"}';
    const usersWith = (o: Partial<AdminUser>) => () =>
        json({ users: [{ ...BEA, ...o }], total: 1 });
    const confirm = async () => {
        const opener = await screen.findByRole('button', { name: REMOVE_BEA });
        fireEvent.click(opener);
        const dialog = await screen.findByRole('dialog', {
            name: 'profileReports.confirmTitle:{"name":"@bea"}',
        });
        expect(bodiesTo('/remove-username')).toEqual([]);
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'profileReports.removeUsername',
            })
        );
        return opener;
    };

    it.each([
        ['whose profile is up', {}],
        ['who is an admin', { profileTakenDown: true, role: 'admin' }],
        ['without an email', { profileTakenDown: true, email: null }],
        ['without a username', { profileTakenDown: true, username: null }],
    ])('is not offered for a person %s', async (_who, o) => {
        routeFetch({ users: usersWith(o) });
        renderSection();
        await screen.findByRole('heading', { level: 3 });
        expect(
            screen.queryByRole('button', {
                name: /^profileReports\.removeUsernameFor/,
            })
        ).toBeNull();
    });

    it('asks first, then says so', async () => {
        let username: string | null = 'bea';
        routeFetch({
            users: () => usersWith({ username, profileTakenDown: true })(),
            removeUsername: () => {
                username = null;
                return json({ status: 'removed' });
            },
        });
        renderSection();
        await confirm();
        expect(
            await screen.findByText(
                'profileReports.usernameRemoved:{"name":"@bea"}'
            )
        ).toBeTruthy();
        expect(bodiesTo('/remove-username')).toEqual([{ username: 'bea' }]);
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(
            screen.getByRole('heading', { name: 'users.title' })
        );
    });

    it('says when the username changed in the meantime', async () => {
        routeFetch({
            users: usersWith({ profileTakenDown: true }),
            removeUsername: () => json({ code: 'USERNAME_CHANGED' }, 409),
        });
        renderSection();
        const opener = await confirm();
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('profileReports.changed')
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(opener);
    });
});
