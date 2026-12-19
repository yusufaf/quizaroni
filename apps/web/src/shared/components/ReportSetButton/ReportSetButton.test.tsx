// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createLightTheme } from 'shared/theme/themes';
import ReportSetButton from './ReportSetButton';

let authenticated = true;

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: authenticated, signOut: vi.fn() }),
}));

vi.mock('react-router-dom', () => {
    const FakeLink = ({
        to,
        state,
        children,
        ...rest
    }: {
        to: string;
        state?: unknown;
        children: React.ReactNode;
    }) => (
        <a href={to} data-state={JSON.stringify(state)} {...rest}>
            {children}
        </a>
    );
    return { Link: FakeLink };
});

const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));

const UUID = '11111111-1111-4111-8111-111111111111';

const respond = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

let fetchMock: ReturnType<typeof vi.fn>;

const renderButton = (variant: 'text' | 'icon' = 'text') =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <QueryClientProvider
                client={
                    new QueryClient({
                        defaultOptions: { mutations: { retry: false } },
                    })
                }
            >
                <ReportSetButton
                    studysetUUID={UUID}
                    title="Cell biology"
                    variant={variant}
                />
            </QueryClientProvider>
        </ThemeProvider>
    );

const openDialog = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'report.action' }));
    return screen.findByRole('dialog', { name: /report\.title/ });
};

const pick = (reason: string) =>
    fireEvent.click(
        screen.getByRole('radio', { name: `report.reasons.${reason}` })
    );

const details = () =>
    screen.getByLabelText<HTMLTextAreaElement>('report.detailsLabel');

const submit = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'report.submit' });

const sentBodies = () =>
    fetchMock.mock.calls
        .filter(([url]) => String(url).endsWith('/reports'))
        .map(([, init]) => JSON.parse((init as RequestInit).body as string));

const dialogGone = () =>
    waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('ReportSetButton', () => {
    beforeEach(() => {
        authenticated = true;
        fetchMock = vi.fn(() => respond(200, { status: 'reported' }));
        vi.stubGlobal('fetch', fetchMock);
        for (const fn of [toastMock.success, toastMock.error, toastMock.info]) {
            fn.mockClear();
        }
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each(['text', 'icon'] as const)(
        'sends a logged-out visitor to login and back to the set (%s)',
        (variant) => {
            authenticated = false;
            renderButton(variant);

            const link = screen.getByRole('link');
            expect(link.getAttribute('href')).toBe('/login');
            expect(JSON.parse(link.getAttribute('data-state') ?? '{}')).toEqual(
                { from: `/view/${UUID}` }
            );
        }
    );

    it('needs a reason, and sends it with the details', async () => {
        renderButton();
        await openDialog();
        expect(
            screen.getByRole('radiogroup', { name: 'report.reasonLabel' })
        ).toBeTruthy();
        expect(submit().disabled).toBe(true);

        pick('copyright');
        fireEvent.change(details(), { target: { value: ' Chapter 3 ' } });
        expect(submit().disabled).toBe(false);
        fireEvent.click(submit());

        await dialogGone();
        expect(sentBodies()).toEqual([
            {
                studysetUUID: UUID,
                reason: 'copyright',
                details: 'Chapter 3',
            },
        ]);
        expect(toastMock.success).toHaveBeenCalledWith('report.success', {
            position: 'bottom-left',
        });
    });

    it('leaves out blank details', async () => {
        renderButton();
        await openDialog();
        pick('spam');
        fireEvent.change(details(), { target: { value: '   ' } });
        fireEvent.click(submit());

        await dialogGone();
        expect(sentBodies()).toEqual([{ studysetUUID: UUID, reason: 'spam' }]);
    });

    it('shows the set as reported and does not open again', async () => {
        renderButton();
        await openDialog();
        pick('spam');
        fireEvent.click(submit());

        await dialogGone();
        const button = screen.getByRole('button', { name: 'report.reported' });
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.hasAttribute('disabled')).toBe(false);
        fireEvent.click(button);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('says when the user had already reported the set', async () => {
        fetchMock.mockImplementation(() =>
            respond(200, { status: 'already_reported' })
        );
        renderButton();
        await openDialog();
        pick('spam');
        fireEvent.click(submit());

        await dialogGone();
        expect(toastMock.info).toHaveBeenCalledWith('report.already', {
            position: 'bottom-left',
        });
        expect(toastMock.success).not.toHaveBeenCalled();
        expect(
            screen.getByRole('button', { name: 'report.reported' })
        ).toBeTruthy();
    });

    it.each([
        [403, 'report.ownSet'],
        [404, 'report.unavailable'],
        [429, 'report.rateLimited'],
        [500, 'report.error'],
    ])('keeps the form after a %s and says why', async (status, message) => {
        fetchMock.mockImplementation(() => respond(status, { message: 'x' }));
        renderButton();
        await openDialog();
        pick('other');
        fireEvent.change(details(), { target: { value: 'My words' } });
        fireEvent.click(submit());

        expect((await screen.findByRole('alert')).textContent).toBe(message);
        expect(details().value).toBe('My words');
        expect(submit().disabled).toBe(false);
    });

    it.each(['cancel', 'leave the page'])(
        'says so in a toast when sending fails after you %s',
        async (how) => {
            let fail = () => {};
            fetchMock.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        fail = () =>
                            resolve(new Response('{}', { status: 500 }));
                    })
            );
            const { unmount } = renderButton();
            await openDialog();
            pick('spam');
            fireEvent.click(submit());
            await waitFor(() => expect(sentBodies()).toHaveLength(1));
            if (how === 'cancel') {
                fireEvent.click(
                    screen.getByRole('button', { name: 'buttons.cancel' })
                );
                await dialogGone();
            } else {
                unmount();
            }
            expect(toastMock.error).not.toHaveBeenCalled();
            fail();

            await waitFor(() =>
                expect(toastMock.error).toHaveBeenCalledWith('report.error', {
                    position: 'bottom-left',
                })
            );
            if (how === 'cancel') {
                await openDialog();
                expect(screen.queryByRole('alert')).toBeNull();
            }
        }
    );

    it('names the card action after the set', async () => {
        renderButton('icon');

        fireEvent.click(
            screen.getByRole('button', { name: 'report.cardLabel' })
        );
        await screen.findByRole('dialog');
        pick('spam');
        fireEvent.click(submit());

        await screen.findByRole('button', { name: 'report.reportedCardLabel' });
    });
});
