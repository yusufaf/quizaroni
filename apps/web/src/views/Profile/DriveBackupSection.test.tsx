// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DEFAULT_USER_DATA } from 'shared/constants';
import DriveBackupBanner from 'views/Home/DriveBackupBanner';
import DriveBackupSection from './DriveBackupSection';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-toastify', () => ({ toast }));
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' } }),
}));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, values?: object) =>
            values ? `${key} ${Object.values(values).join()}` : key,
    }),
}));

const CONNECTED = {
    enabled: true,
    connected: true,
    email: 'me@gmail.example',
    lastSuccessAt: '2026-11-01T10:00:00.000Z',
    nextAttemptAt: '2026-11-08T10:00:00.000Z',
    running: false,
    retrying: false,
    problem: null as string | null,
};
const NOT_CONNECTED = {
    ...CONNECTED,
    connected: false,
    email: null,
    lastSuccessAt: null,
    nextAttemptAt: null,
};

const assign = vi.fn();
let replies: Record<string, unknown>;
const fetchMock = vi.fn(async (url: string) => {
    const path = url.split('/').pop()!;
    const reply = replies[path];
    if (reply instanceof Response) return reply.clone();
    return reply === undefined
        ? new Response('{}', { status: 500 })
        : Response.json(reply);
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', { ...window.location, assign });
    replies = { status: CONNECTED };
});

const Where = () => <p data-testid="search">{useLocation().search}</p>;

const show = (search = '?tab=Account') =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter initialEntries={[`/settings${search}`]}>
                <DriveBackupSection userData={DEFAULT_USER_DATA} />
                <DriveBackupBanner />
                <Where />
            </MemoryRouter>
        </QueryClientProvider>
    );

const button = (name: string) =>
    screen.findByRole('button', { name: `driveBackup.${name}` });
const heading = () => screen.findByRole('heading', { level: 2 });
const calls = (path: string) =>
    fetchMock.mock.calls.filter(([url]) => url.endsWith(path)).length;

describe('DriveBackupSection', () => {
    it('renders nothing while the server has it off', async () => {
        replies.status = { enabled: false };
        show();
        await waitFor(() => expect(calls('/status')).toBe(1));
        expect(screen.queryByRole('heading')).toBeNull();
    });

    it('sends the user to Google to connect', async () => {
        replies = {
            status: NOT_CONNECTED,
            connect: { url: 'https://accounts.google.com/o/oauth2/v2/auth?a' },
        };
        show();
        fireEvent.click(await button('connect'));
        await waitFor(() =>
            expect(assign).toHaveBeenCalledWith(
                'https://accounts.google.com/o/oauth2/v2/auth?a'
            )
        );
    });

    it('goes nowhere else', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        replies = {
            status: NOT_CONNECTED,
            connect: { url: 'https://accounts.google.com.evil.example/' },
        };
        show();
        fireEvent.click(await button('connect'));
        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(assign).not.toHaveBeenCalled();
    });

    it('takes focus and says how it went after coming back', async () => {
        show('?tab=Account&drive=connected');
        await waitFor(async () =>
            expect(document.activeElement).toBe(await heading())
        );
        expect(screen.getByRole('status').textContent).toBe('driveBackup.done');
        expect(screen.getByTestId('search').textContent).toBe('?tab=Account');
    });

    it.each([
        ['cancelled', 'connectCancelled'],
        ['expired', 'connectExpired'],
        ['permission', 'connectPermission'],
        ['failed', 'connectFailed'],
    ])('explains a connect that ended in %s', async (result, key) => {
        replies.status = NOT_CONNECTED;
        show(`?tab=Account&drive=${result}`);
        expect((await screen.findByRole('alert')).textContent).toBe(
            `driveBackup.${key}`
        );
    });

    it('says nothing for a made-up result', async () => {
        show('?tab=Account&drive=toString');
        await heading();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByRole('status').textContent).toBe('');
    });

    it('follows a backup until it ends', async () => {
        replies.run = { ...CONNECTED, running: true };
        show();
        fireEvent.click(await button('run'));
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toBe(
                'driveBackup.running'
            )
        );
        fireEvent.click(await button('run'));
        expect(calls('/run')).toBe(1);
        await waitFor(
            () =>
                expect(screen.getByRole('status').textContent).toBe(
                    'driveBackup.done'
                ),
            { timeout: 4000 }
        );
    });

    it('says so when the same problem comes back', async () => {
        const full = { ...CONNECTED, problem: 'drive_full' };
        replies = { status: full, run: full };
        show();
        fireEvent.click(await button('run'));
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toBe(
                'driveBackup.runProblem'
            )
        );
    });

    it('says to wait after too many backups', async () => {
        replies.run = new Response('{}', { status: 429 });
        show();
        fireEvent.click(await button('run'));
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('driveBackup.runLimited')
        );
    });

    it('shows that the connection ended when a backup is refused', async () => {
        show();
        const run = await button('run');
        replies = {
            status: { ...CONNECTED, problem: 'reconnect' },
            run: new Response('{}', { status: 409 }),
        };
        fireEvent.click(run);
        await button('reconnect');
        expect(toast.error).toHaveBeenCalledWith('driveBackup.runNotStarted');
    });

    it('reports no backup from an old link once disconnected', async () => {
        replies.status = NOT_CONNECTED;
        show('?tab=Account&drive=connected');
        await button('connect');
        expect(screen.getByRole('status').textContent).toBe('');
    });

    it('offers to connect again when access is gone', async () => {
        replies.status = { ...CONNECTED, problem: 'reconnect' };
        show();
        await button('reconnect');
        expect(
            screen.queryByRole('button', { name: 'driveBackup.run' })
        ).toBeNull();
        expect(screen.getByText('driveBackup.problemReconnect')).toBeTruthy();
    });

    it('disconnects and keeps focus in the section', async () => {
        replies.disconnect = NOT_CONNECTED;
        show();
        fireEvent.click(await button('disconnect'));
        await button('connect');
        await waitFor(async () =>
            expect(document.activeElement).toBe(await heading())
        );
    });
});

describe('DriveBackupBanner', () => {
    it('links to the settings only when backups have a problem', async () => {
        const { unmount } = show();
        await heading();
        expect(screen.queryByText('home.driveBackupStopped')).toBeNull();
        unmount();

        replies.status = { ...CONNECTED, problem: 'drive_full' };
        show();
        const link = await screen.findByRole('link', {
            name: 'home.driveBackupFix',
        });
        expect(link.getAttribute('href')).toBe('/settings?tab=Account');
    });
});
