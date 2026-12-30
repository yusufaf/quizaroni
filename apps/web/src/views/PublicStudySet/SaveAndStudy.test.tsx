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
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import SavePublicSetButton from 'shared/components/SavePublicSetButton/SavePublicSetButton';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'shared/theme/themes';
import SaveAndStudy from './SaveAndStudy';

const SET = '11111111-1111-4111-8111-111111111111';
const COPY = '22222222-2222-4222-8222-222222222222';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));

vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: true }),
}));

const fetchMock = vi.fn();
const respond = (status: number, body: unknown) =>
    fetchMock.mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify(body), { status }))
    );

const At = () => <p>{`at:${useLocation().pathname}`}</p>;
const open = (copyUUID?: string) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter initialEntries={[`/view/${SET}`]}>
                <SaveAndStudy studysetUUID={SET} copyUUID={copyUUID} />
                <At />
            </MemoryRouter>
        </QueryClientProvider>
    );
const button = () => screen.getByRole('button', { name: 'save.andStudy' });

describe('SaveAndStudy', () => {
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('saves one copy, even on a double click, and opens it', async () => {
        respond(200, {
            message: 'ok',
            studyset: {
                studysetUUID: COPY,
                createdAt: '2026-10-01T12:00:00.000Z',
            },
        });
        open();
        fireEvent.click(button());
        fireEvent.click(button());
        await screen.findByText(`at:/view/${COPY}`);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('waits for a save the other button started', async () => {
        fetchMock.mockReturnValue(new Promise(() => {}));
        render(
            <ThemeProvider theme={createLightTheme()}>
                <QueryClientProvider client={new QueryClient()}>
                    <MemoryRouter>
                        <SavePublicSetButton
                            studysetUUID={SET}
                            title="Set"
                            variant="text"
                        />
                        <SaveAndStudy studysetUUID={SET} />
                    </MemoryRouter>
                </QueryClientProvider>
            </ThemeProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: 'save.action' }));
        await waitFor(() =>
            expect(
                screen.getAllByRole('button', { name: 'save.saving' })
            ).toHaveLength(2)
        );
        for (const each of screen.getAllByRole('button')) fireEvent.click(each);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    });

    it('opens the copy already saved on this visit', async () => {
        open(COPY);
        fireEvent.click(screen.getByRole('button', { name: 'save.open' }));
        await screen.findByText(`at:/view/${COPY}`);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        [413, { code: 'SET_LIMIT' }, 'errors.tooManySets'],
        [404, { message: 'Not found' }, 'save.unavailable'],
        [500, { message: 'boom' }, 'save.error'],
    ])('a %s says why and stays', async (status, body, message) => {
        respond(status, body);
        open();
        fireEvent.click(button());
        await waitFor(() =>
            expect(toastMock.error).toHaveBeenCalledWith(message, {
                position: 'bottom-left',
            })
        );
        expect(screen.getByText(`at:/view/${SET}`)).toBeTruthy();
    });
});
