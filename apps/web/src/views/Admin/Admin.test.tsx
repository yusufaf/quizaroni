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
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'react-toastify';
import Admin from './Admin';

// Has its own tests, and needs a data router.
vi.mock('./BrandingSection', () => ({ default: () => null }));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
        i18n: { language: 'en' },
    }),
}));

const session = {
    isAuthenticated: true,
    user: {
        id: 'a1',
        email: 'admin@example.com',
        name: 'Admin',
        role: 'admin',
    },
};
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => session,
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const NOW = '2026-11-14T10:00:00.000Z';
const LATER = '2026-11-21T10:00:00.000Z';
const INVITE = {
    id: 'inv-1',
    email: null,
    maxUses: 5,
    uses: 2,
    status: 'active',
    createdAt: NOW,
    expiresAt: LATER,
    revokedAt: null,
};
const MESSAGE = {
    id: 'm1',
    kind: 'password_reset',
    to: 'bea@example.com',
    subject: 'Reset your Quizaroni password',
    link: 'http://localhost/reset-password?token=abc',
    delivery: 'failed',
    createdAt: NOW,
    expiresAt: LATER,
};
const LINK = 'http://localhost/signUp?invite=tok';

const fetchMock = vi.fn<typeof fetch>();

const TEACHER_REQUEST = {
    userId: 'u2',
    name: 'Bea',
    email: 'bea@example.com',
    requestedAt: NOW,
};

const SET_ID = '11111111-1111-4111-8111-111111111111';
const REPORTED = {
    studysetUUID: SET_ID,
    title: 'Bones',
    listed: true,
    owner: {
        id: 'u-owen',
        name: 'Owen',
        username: 'owen1',
        email: 'owen@example.com',
        listedSets: 1,
    },
    reportCount: 3,
    reasons: [
        { reason: 'spam', count: 2 },
        { reason: 'copyright', count: 1 },
    ],
    details: [{ reason: 'copyright', text: 'From chapter 3', createdAt: NOW }],
    latestReportedAt: NOW,
};

const routeFetch = (
    o: {
        invites?: unknown[];
        messages?: unknown[];
        classes?: boolean;
        teacherRequests?: unknown[];
        reports?: unknown[];
        images?: { pageId: number; state: string; reportedAt: string }[];
        imageAction?: () => Response;
        reportAction?: () => Response;
        publish?: boolean;
    } = {}
) => {
    let reports = o.reports ?? [];
    let images = o.images ?? [];
    return fetchMock.mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === '/api/public/publish-status') {
            return json({ enabled: o.publish ?? true });
        }
        if (url === '/api/admin/reports') return json({ reports });
        if (url === '/api/admin/profile-reports') return json({ reports: [] });
        if (url === '/api/admin/image-reports') return json({ images });
        if (url.startsWith('/api/admin/image-reports/')) {
            if (o.imageAction) return o.imageAction();
            const [id, action] = url.split('/').slice(-2);
            const state = action === 'hide' ? 'hidden' : 'allowed';
            images = images.map((image) =>
                image.pageId === Number(id) ? { ...image, state } : image
            );
            return json({ status: state });
        }
        if (url.startsWith('/api/admin/users?')) {
            return json({ users: [], total: 0 });
        }
        if (url.startsWith('/api/admin/reports/')) {
            if (o.reportAction) return o.reportAction();
            reports = [];
            return json({
                status: {
                    hide: 'hidden',
                    unpublish: 'unpublished',
                    dismiss: 'dismissed',
                }[url.split('/').pop()!],
            });
        }
        if (url.endsWith('/hide-sets')) {
            if (o.reportAction) return o.reportAction();
            reports = [];
            return json({ status: 'hidden', count: 3 });
        }
        if (url === '/api/teacher/status') {
            return json(
                o.classes
                    ? {
                          enabled: true,
                          policy: 'admin_approved',
                          status: 'none',
                      }
                    : { enabled: false }
            );
        }
        if (url === '/api/admin/teacher-requests') {
            return json({ requests: o.teacherRequests ?? [TEACHER_REQUEST] });
        }
        if (url.endsWith('/approve')) return json({ status: 'approved' });
        if (url.endsWith('/decline')) return json({ status: 'none' });
        if (url === '/api/admin/invites' && init?.method === 'POST') {
            return json(
                {
                    invite: { ...INVITE, id: 'inv-2', maxUses: 1, uses: 0 },
                    link: LINK,
                },
                201
            );
        }
        if (url === '/api/admin/invites') {
            return json({ invites: o.invites ?? [INVITE] });
        }
        if (url.endsWith('/revoke')) {
            return json({
                invite: { ...INVITE, status: 'revoked', revokedAt: NOW },
            });
        }
        if (url === '/api/admin/outbox') {
            return json({ smtp: false, messages: o.messages ?? [MESSAGE] });
        }
        return json({ message: 'Not found' }, 404);
    });
};

const renderAdmin = () =>
    render(
        <QueryClientProvider
            client={
                new QueryClient({
                    defaultOptions: { queries: { retry: false } },
                })
            }
        >
            <MemoryRouter>
                <Admin />
            </MemoryRouter>
        </QueryClientProvider>
    );

const postBodies = (path: string) =>
    fetchMock.mock.calls
        .filter(
            ([url, init]) => String(url) === path && init?.method === 'POST'
        )
        .map(([, init]) => JSON.parse(String(init?.body)));

beforeEach(() => {
    session.user.role = 'admin';
    fetchMock.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Admin', () => {
    it('tells a non-admin the page is admin-only and loads nothing', () => {
        session.user.role = 'user';
        routeFetch();
        renderAdmin();
        expect(screen.getByText('notAdmin')).toBeTruthy();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('lists invites and outbox messages', async () => {
        routeFetch();
        renderAdmin();
        const table = await screen.findByRole('table', {
            name: 'invitesTitle',
        });
        expect(within(table).getByText('anyone')).toBeTruthy();
        expect(within(table).getByText('2/5')).toBeTruthy();
        expect(within(table).getByText('statuses.active')).toBeTruthy();
        expect(
            await screen.findByText('kinds.password_reset · bea@example.com')
        ).toBeTruthy();
        expect(screen.getByText('deliveryFailed')).toBeTruthy();
        expect(screen.getByText(/^smtpOff/)).toBeTruthy();
        const docs = screen.getByRole('link', { name: /smtpDocsLink/ });
        expect(docs.getAttribute('href')).toBe(
            'https://docs.quizaroni.com/self-host/email/'
        );
        expect(docs.getAttribute('target')).toBe('_blank');
        expect(screen.getByDisplayValue(MESSAGE.link)).toBeTruthy();
    });

    it('creates an invite with the defaults and shows its link', async () => {
        routeFetch();
        renderAdmin();
        fireEvent.click(screen.getByRole('button', { name: 'createInvite' }));
        expect(await screen.findByDisplayValue(LINK)).toBeTruthy();
        expect(screen.getByText('linkShownOnce')).toBeTruthy();
        expect(postBodies('/api/admin/invites')).toEqual([
            { days: 7, maxUses: 1 },
        ]);
    });

    it('sends an email invite without max uses', async () => {
        routeFetch();
        renderAdmin();
        fireEvent.change(screen.getByLabelText(/inviteEmail/), {
            target: { value: ' bea@example.com ' },
        });
        expect(
            (screen.getByLabelText(/maxUses/) as HTMLInputElement).disabled
        ).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'createInvite' }));
        await screen.findByDisplayValue(LINK);
        expect(postBodies('/api/admin/invites')).toEqual([
            { email: 'bea@example.com', days: 7 },
        ]);
    });

    it('copies a link to the clipboard', async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        routeFetch({ invites: [] });
        renderAdmin();
        const button = await screen.findByRole('button', {
            name: 'copyLinkFor:{"label":"link"}',
        });
        fireEvent.click(button);
        await waitFor(() =>
            expect(writeText).toHaveBeenCalledWith(MESSAGE.link)
        );
        expect(toast.success).toHaveBeenCalledWith('copied', expect.anything());
    });

    it('selects the link for copying by hand when the clipboard is missing', async () => {
        vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
        routeFetch({ invites: [] });
        renderAdmin();
        const button = await screen.findByRole('button', {
            name: 'copyLinkFor:{"label":"link"}',
        });
        fireEvent.click(button);
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'copyManually',
                expect.anything()
            )
        );
        const field = screen.getByDisplayValue(
            MESSAGE.link
        ) as HTMLInputElement;
        expect(document.activeElement).toBe(field);
        expect(field.selectionStart).toBe(0);
        expect(field.selectionEnd).toBe(MESSAGE.link.length);
    });

    it('revokes an active invite', async () => {
        routeFetch();
        renderAdmin();
        fireEvent.click(
            await screen.findByRole('button', {
                name: 'revokeFor:{"target":"anyone"}',
            })
        );
        await waitFor(() =>
            expect(postBodies('/api/admin/invites/inv-1/revoke')).toEqual([{}])
        );
    });

    it('says when there are no invites or messages', async () => {
        routeFetch({ invites: [], messages: [] });
        renderAdmin();
        expect(await screen.findByText('noInvites')).toBeTruthy();
        expect(await screen.findByText('outboxEmpty')).toBeTruthy();
    });

    it('hides teacher requests while classrooms are off', async () => {
        routeFetch();
        renderAdmin();
        await screen.findByRole('table', { name: 'invitesTitle' });
        await waitFor(() =>
            expect(
                fetchMock.mock.calls.some(
                    ([url]) => String(url) === '/api/teacher/status'
                )
            ).toBe(true)
        );
        expect(screen.queryByText('teacherRequestsTitle')).toBeNull();
        expect(
            fetchMock.mock.calls.some(
                ([url]) => String(url) === '/api/admin/teacher-requests'
            )
        ).toBe(false);
    });

    it('lists pending teacher requests', async () => {
        routeFetch({ classes: true });
        renderAdmin();
        const table = await screen.findByRole('table', {
            name: 'teacherRequestsTitle',
        });
        expect(within(table).getByText('Bea')).toBeTruthy();
        expect(within(table).getByText('bea@example.com')).toBeTruthy();
    });

    it('approves and declines a teacher request', async () => {
        routeFetch({ classes: true });
        renderAdmin();
        fireEvent.click(
            await screen.findByRole('button', {
                name: 'approveFor:{"target":"bea@example.com"}',
            })
        );
        await waitFor(() =>
            expect(
                postBodies('/api/admin/teacher-requests/u2/approve')
            ).toEqual([{}])
        );
        fireEvent.click(
            await screen.findByRole('button', {
                name: 'declineFor:{"target":"bea@example.com"}',
            })
        );
        await waitFor(() =>
            expect(
                postBodies('/api/admin/teacher-requests/u2/decline')
            ).toEqual([{}])
        );
    });

    it('says when there are no teacher requests', async () => {
        routeFetch({ classes: true, teacherRequests: [] });
        renderAdmin();
        expect(await screen.findByText('noTeacherRequests')).toBeTruthy();
    });
});

describe('Admin reported images', () => {
    const image = { pageId: 7, state: 'reported', reportedAt: NOW };
    const button = (action: string) =>
        screen.findByRole('button', {
            name: `imageReports.actionFor:{"action":"imageReports.${action}","id":7}`,
        });

    it('says when there are none', async () => {
        routeFetch();
        renderAdmin();
        expect(await screen.findByText('imageReports.empty')).toBeTruthy();
    });

    it('links to the image without showing it, and lets a decision be changed', async () => {
        routeFetch({ images: [image] });
        renderAdmin();
        const link = await screen.findByRole('link', {
            name: /^imageReports\.image/,
        });
        expect(link.getAttribute('href')).toBe(
            'https://commons.wikimedia.org/?curid=7'
        );
        expect(link.closest('li')!.querySelector('img')).toBeNull();
        expect(screen.getByText('imageReports.reported')).toBeTruthy();

        fireEvent.click(await button('keepHidden'));
        expect(await screen.findByText('imageReports.hidden')).toBeTruthy();
        expect(
            screen.getByText('imageReports.nowHidden:{"id":7}')
        ).toBeTruthy();
        expect(document.activeElement).toBe(
            screen.getByRole('heading', { name: 'imageReports.title' })
        );

        fireEvent.click(await button('show'));
        expect(await screen.findByText('imageReports.allowed')).toBeTruthy();
        fireEvent.click(await button('hide'));
        expect(await screen.findByText('imageReports.hidden')).toBeTruthy();
    });

    it('says when a decision fails', async () => {
        routeFetch({ images: [image], imageAction: () => json({}, 500) });
        renderAdmin();
        fireEvent.click(await button('show'));
        expect(await screen.findByText('reports.failed')).toBeTruthy();
        expect(screen.getByText('imageReports.reported')).toBeTruthy();
    });
});

describe('Admin reported profiles', () => {
    it('has no section while nobody has reported one', async () => {
        routeFetch();
        renderAdmin();
        await screen.findByText('reports.empty');
        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/profile-reports',
                expect.anything()
            )
        );
        expect(screen.queryByText('profileReports.title')).toBeNull();
    });
});

describe('Admin reports', () => {
    const button = (action: string, title = 'Bones') =>
        screen.findByRole<HTMLButtonElement>('button', {
            name: `reports.${action}For:{"title":"${title}"}`,
        });
    const actionUrl = (action: string) =>
        `/api/admin/reports/${SET_ID}/${action}`;
    const confirmHide = async () => {
        fireEvent.click(await button('hide'));
        const dialog = await screen.findByRole('dialog', {
            name: 'reports.confirmTitle:{"title":"Bones"}',
        });
        fireEvent.click(
            within(dialog).getByRole('button', { name: 'reports.hide' })
        );
    };
    const heading = () =>
        screen.getByRole('heading', { name: 'reports.title' });
    const expectDone = async (status: string) => {
        expect(
            await screen.findByText(`reports.${status}:{"title":"Bones"}`)
        ).toBeTruthy();
        expect(await screen.findByText('reports.empty')).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(heading()));
    };

    it('lists a reported set with its owner, reasons and details', async () => {
        routeFetch({ reports: [REPORTED] });
        renderAdmin();
        const link = await screen.findByRole('link', { name: 'Bones' });
        expect(link.getAttribute('href')).toBe(`/view/${SET_ID}`);
        expect(
            screen.getByText('Owen · @owen1 · owen@example.com')
        ).toBeTruthy();
        expect(screen.getByText(/^reports\.summary:\{"count":3,/)).toBeTruthy();
        expect(screen.getByText('common:report.reasons.spam · 2')).toBeTruthy();
        expect(
            screen.getByText('common:report.reasons.copyright · 1')
        ).toBeTruthy();
        expect(screen.getByText('From chapter 3')).toBeTruthy();
        expect(screen.queryByText('reports.notPublic')).toBeNull();
    });

    it('links a set shared by link only through its link', async () => {
        const shareToken = 'ab'.repeat(16);
        routeFetch({ reports: [{ ...REPORTED, listed: false, shareToken }] });
        renderAdmin();
        const link = await screen.findByRole('link', { name: 'Bones' });
        expect(link.getAttribute('href')).toBe(`/view/${shareToken}`);
        expect(screen.queryByText('reports.notPublic')).toBeNull();
        expect(await button('unpublish')).toBeTruthy();
        // It is the owner's one public set, so there are no others to hide.
        expect(
            screen.queryByRole('button', { name: /^reports\.hideOwnerFor/ })
        ).toBeNull();
    });

    it('says when there are no reports', async () => {
        routeFetch();
        renderAdmin();
        expect(await screen.findByText('reports.empty')).toBeTruthy();
    });

    it('says when the reports cannot be loaded', async () => {
        routeFetch({ reports: [{ studysetUUID: 'broken' }] });
        renderAdmin();
        expect((await screen.findByRole('alert')).textContent).toBe(
            'loadFailed'
        );
    });

    it('leaves out a missing username and email', async () => {
        routeFetch({
            reports: [
                {
                    ...REPORTED,
                    owner: { ...REPORTED.owner, username: null, email: null },
                },
            ],
        });
        renderAdmin();
        expect(await screen.findByText('Owen')).toBeTruthy();
    });

    it('names an untitled set', async () => {
        routeFetch({ reports: [{ ...REPORTED, title: '' }] });
        renderAdmin();
        expect(
            await screen.findByRole('link', { name: 'explore:tile.untitled' })
        ).toBeTruthy();
        expect(await button('dismiss', 'explore:tile.untitled')).toBeTruthy();
    });

    it('offers no link and no Unpublish for a set that is not public', async () => {
        routeFetch({ reports: [{ ...REPORTED, listed: false }] });
        renderAdmin();
        expect(await screen.findByText('reports.notPublic')).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Bones' })).toBeNull();
        expect(
            screen.queryByRole('button', { name: /^reports\.unpublishFor/ })
        ).toBeNull();
        expect(await button('hide')).toBeTruthy();
    });

    it('drops the link but keeps Unpublish while publishing is off', async () => {
        routeFetch({ reports: [REPORTED], publish: false });
        renderAdmin();
        expect(await screen.findByText('reports.notPublic')).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Bones' })).toBeNull();
        expect(await button('unpublish')).toBeTruthy();
    });

    it('hides a set only after confirming', async () => {
        routeFetch({ reports: [REPORTED] });
        renderAdmin();
        fireEvent.click(await button('hide'));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('reports.confirmBody')).toBeTruthy();
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'common:buttons.cancel',
            })
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(postBodies(actionUrl('hide'))).toEqual([]);

        await confirmHide();
        await expectDone('hidden');
        expect(postBodies(actionUrl('hide'))).toEqual([{}]);
    });

    it.each([
        ['unpublish', 'unpublished'],
        ['dismiss', 'dismissed'],
    ])('%s acts at once', async (action, status) => {
        routeFetch({ reports: [REPORTED] });
        renderAdmin();
        fireEvent.click(await button(action));
        await expectDone(status);
        expect(postBodies(actionUrl(action))).toEqual([{}]);
    });

    describe('hiding everything by an owner', () => {
        const PROLIFIC = {
            ...REPORTED,
            owner: { ...REPORTED.owner, listedSets: 3 },
        };
        const HIDE_URL = '/api/admin/users/u-owen/hide-sets';
        const NAME = 'reports.hideOwnerFor:{"name":"Owen (@owen1)"}';
        const openDialog = async () => {
            fireEvent.click(await screen.findByRole('button', { name: NAME }));
            return screen.findByRole('dialog', {
                name: 'reports.confirmOwnerTitle:{"name":"Owen (@owen1)"}',
            });
        };
        const confirm = async () =>
            fireEvent.click(
                within(await openDialog()).getByRole('button', {
                    name: 'reports.hideOwner',
                })
            );

        it.each([
            ['the reported set is their only public one', REPORTED, false],
            ['they have others', PROLIFIC, true],
            [
                'their one public set is another one',
                { ...REPORTED, listed: false },
                true,
            ],
        ])('when %s', async (_name, set, offered) => {
            routeFetch({ reports: [set] });
            renderAdmin();
            await button('hide');
            expect(screen.queryByRole('button', { name: NAME }) !== null).toBe(
                offered
            );
        });

        it.each([
            [
                'their email without a username',
                'owen@example.com',
                'Owen (owen@example.com)',
            ],
            ['their name alone without either', null, 'Owen'],
        ])('names the owner by %s', async (_name, email, name) => {
            routeFetch({
                reports: [
                    {
                        ...PROLIFIC,
                        owner: { ...PROLIFIC.owner, username: null, email },
                    },
                ],
            });
            renderAdmin();
            expect(
                await screen.findByRole('button', {
                    name: `reports.hideOwnerFor:{"name":"${name}"}`,
                })
            ).toBeTruthy();
        });

        it('posts only after confirming', async () => {
            routeFetch({ reports: [PROLIFIC] });
            renderAdmin();
            const dialog = await openDialog();
            expect(
                within(dialog).getByText('reports.confirmOwnerBody:{"total":3}')
            ).toBeTruthy();
            fireEvent.click(
                within(dialog).getByRole('button', {
                    name: 'common:buttons.cancel',
                })
            );
            await waitFor(() =>
                expect(screen.queryByRole('dialog')).toBeNull()
            );
            expect(postBodies(HIDE_URL)).toEqual([]);

            await confirm();
            expect(
                await screen.findByText(
                    'reports.ownerHidden:{"name":"Owen (@owen1)"}'
                )
            ).toBeTruthy();
            await waitFor(() => expect(document.activeElement).toBe(heading()));
            expect(postBodies(HIDE_URL)).toEqual([{}]);
            expect(postBodies(actionUrl('hide'))).toEqual([]);
        });

        it('says so and returns to the button when it fails', async () => {
            routeFetch({
                reports: [PROLIFIC],
                reportAction: () => json({ message: 'x' }, 500),
            });
            renderAdmin();
            await confirm();
            expect((await screen.findByRole('alert')).textContent).toBe(
                'reports.failed'
            );
            await waitFor(() =>
                expect(screen.queryByRole('dialog')).toBeNull()
            );
            const opener = screen.getByRole('button', { name: NAME });
            await waitFor(() => expect(document.activeElement).toBe(opener));
        });
    });

    it('closes the dialog and says so when hiding fails', async () => {
        routeFetch({
            reports: [REPORTED],
            reportAction: () => json({ message: 'x' }, 500),
        });
        renderAdmin();
        await confirmHide();
        expect((await screen.findByRole('alert')).textContent).toBe(
            'reports.failed'
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        const hide = await button('hide');
        await waitFor(() => expect(document.activeElement).toBe(hide));
    });
});
