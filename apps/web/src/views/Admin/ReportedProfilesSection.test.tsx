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
import type { ReportedProfile } from 'state/api/adminAPI';
import ReportedProfilesSection from './ReportedProfilesSection';

vi.mock('react-i18next', async () => {
    const t = (key: string, options?: Record<string, unknown>) =>
        options ? `${key}:${JSON.stringify(options)}` : key;
    return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

const NOW = '2027-01-01T10:00:00.000Z';
const REPORT: ReportedProfile = {
    user: {
        id: 'u-sam',
        name: 'Sam',
        username: 'nice',
        email: 'sam@example.com',
        isAdmin: false,
    },
    profile: { about: 'I make sets.', enabled: true, takenDown: false },
    reported: [{ username: 'rude', about: 'Rude things.' }],
    reportCount: 2,
    reasons: [
        { reason: 'impersonation', count: 1 },
        { reason: 'offensive', count: 1 },
    ],
    details: [{ reason: 'offensive', text: 'So rude', createdAt: NOW }],
    latestReportedAt: NOW,
};
const withUser = (user: Partial<ReportedProfile['user']>) => ({
    ...REPORT,
    user: { ...REPORT.user, ...user },
});

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
});

const show = (report: unknown, act?: () => Response) => {
    let reports = [report];
    fetchMock.mockImplementation(async (input) => {
        const url = String(input);
        if (url === '/api/admin/profile-reports') return json({ reports });
        if (act) return act();
        reports = [];
        return json({
            status: {
                'take-down': 'taken_down',
                'remove-username': 'removed',
                dismiss: 'dismissed',
            }[url.split('/').pop()!],
        });
    });
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    render(
        <QueryClientProvider client={client}>
            <MemoryRouter>
                <ReportedProfilesSection />
            </MemoryRouter>
        </QueryClientProvider>
    );
    return client;
};

const TAKE_DOWN = 'profileReports.takeDownFor:{"name":"@nice"}';
const REMOVE = 'profileReports.removeUsernameFor:{"name":"@nice"}';
const DISMISS = 'reports.dismissFor:{"title":"@nice"}';
const button = (name: string) => screen.findByRole('button', { name });
const sent = () =>
    fetchMock.mock.calls
        .filter(([, init]) => init?.method === 'POST')
        .map(([url, init]) => [url, JSON.parse(init?.body as string)]);
const heading = () =>
    screen.getByRole('heading', { name: 'profileReports.title' });
const confirmRemoval = async () => {
    fireEvent.click(await button(REMOVE));
    const dialog = await screen.findByRole('dialog', {
        name: 'profileReports.confirmTitle:{"name":"@nice"}',
    });
    expect(
        within(dialog).getByText(
            'profileReports.confirmSignIn:{"email":"sam@example.com"}'
        )
    ).toBeTruthy();
    expect(sent()).toEqual([]);
    fireEvent.click(
        within(dialog).getByRole('button', {
            name: 'profileReports.removeUsername',
        })
    );
};

describe('ReportedProfilesSection', () => {
    it('shows the profile as it was reported and as it is now', async () => {
        show(REPORT);
        await button(TAKE_DOWN);
        const [then, now] = screen
            .getAllByRole('definition')
            .map((el) => el.textContent);
        expect(then).toBe('@rudeRude things.');
        expect(now).toBe('@niceI make sets.');
        expect(screen.getByText('So rude')).toBeTruthy();
        expect(
            screen.getByText('common:report.reasons.impersonation · 1')
        ).toBeTruthy();
        expect(screen.queryByText('profileReports.turnedOff')).toBeNull();
    });

    it('says when the profile was turned off', async () => {
        show({ ...REPORT, profile: { ...REPORT.profile, enabled: false } });
        expect(
            await screen.findByText('profileReports.turnedOff')
        ).toBeTruthy();
    });

    it.each([
        [{}, '/u/nice'],
        [{ enabled: false }, null],
        [{ takenDown: true }, null],
    ])(
        'links the name only to a profile that opens (%j)',
        async (profile, to) => {
            show({ ...REPORT, profile: { ...REPORT.profile, ...profile } });
            const name = await screen.findByRole('heading', { name: '@nice' });
            expect(
                within(name).queryByRole('link')?.getAttribute('href') ?? null
            ).toBe(to);
        }
    );

    it.each([
        [TAKE_DOWN, 'take-down', 'profileReports.takenDown:{"name":"@nice"}'],
        [DISMISS, 'dismiss', 'reports.dismissed:{"title":"@nice"}'],
    ])('%s acts at once and says so', async (name, action, message) => {
        show(REPORT);
        fireEvent.click(await button(name));
        expect(await screen.findByText(message)).toBeTruthy();
        expect(sent()).toEqual([
            [
                `/api/admin/profile-reports/u-sam/${action}`,
                { username: 'nice' },
            ],
        ]);
        // The section stays, or the message would go with the last report.
        expect(await screen.findByText('profileReports.empty')).toBeTruthy();
        expect(document.activeElement).toBe(heading());
    });

    it('asks before removing a username', async () => {
        show(REPORT);
        await confirmRemoval();
        expect(
            await screen.findByText(
                'profileReports.usernameRemoved:{"name":"@nice"}'
            )
        ).toBeTruthy();
        expect(sent()).toEqual([
            [
                '/api/admin/profile-reports/u-sam/remove-username',
                { username: 'nice' },
            ],
        ]);
        await waitFor(() => expect(document.activeElement).toBe(heading()));
    });

    it('says when the username changed in the meantime', async () => {
        show(REPORT, () => json({ code: 'USERNAME_CHANGED' }, 409));
        await confirmRemoval();
        expect((await screen.findByRole('alert')).textContent).toBe(
            'profileReports.changed'
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        const opener = await button(REMOVE);
        await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it('keeps the dialog when another admin empties the list', async () => {
        const client = show(REPORT);
        fireEvent.click(await button(REMOVE));
        await screen.findByRole('dialog');
        fetchMock.mockImplementation(async () => json({ reports: [] }));
        await client.invalidateQueries();
        expect(await screen.findByText('profileReports.empty')).toBeTruthy();
        fireEvent.click(
            within(screen.getByRole('dialog')).getByRole('button', {
                name: 'common:buttons.cancel',
            })
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(screen.queryByText('profileReports.title')).toBeNull();
    });

    it('says when it failed for another reason', async () => {
        show(REPORT, () => json({}, 500));
        fireEvent.click(await button(TAKE_DOWN));
        expect((await screen.findByRole('alert')).textContent).toBe(
            'reports.failed'
        );
    });

    it.each([
        ['without an email address', withUser({ email: null })],
        ['of an admin', withUser({ isAdmin: true })],
    ])('offers no username removal for an account %s', async (_who, report) => {
        show(report);
        await button(TAKE_DOWN);
        expect(screen.queryByRole('button', { name: REMOVE })).toBeNull();
    });

    it('names a person without a username', async () => {
        show(withUser({ username: null }));
        expect(
            await button('profileReports.takeDownFor:{"name":"Sam"}')
        ).toBeTruthy();
        expect(
            screen.queryByRole('button', {
                name: /^profileReports\.removeUsernameFor/,
            })
        ).toBeNull();
    });

    it('says when the reports cannot be loaded', async () => {
        show({ user: 'broken' });
        expect((await screen.findByRole('alert')).textContent).toBe(
            'loadFailed'
        );
    });
});
