// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import {
    act,
    render,
    screen,
    fireEvent,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { toast } from 'react-toastify';
import { PublishStudysetError } from 'state/api/studysetsAPI';
import { Studyset } from 'shared/types';
import ShareDialog from './ShareDialog';

const theme = createTheme();
const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// Mocked wholesale: the real react-router-dom can't load under React 18 here
// (see ImportCardsModal.test.tsx). AppStyles only uses Link for styling.
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

type Callbacks = { onSuccess?: () => void; onError?: (e: unknown) => void };
type Mutate = (vars: { studysetUUID: string }, o: Callbacks) => void;
const share = { mutate: vi.fn<Mutate>(), isPending: false };
const unshare = { mutate: vi.fn<Mutate>(), isPending: false };
vi.mock('state/api/studysetsAPI', async () => ({
    ...(await vi.importActual('state/api/studysetsAPI')),
    useShareStudyset: () => ({ ...share }),
    useUnshareStudyset: () => ({ ...unshare }),
}));

const TOKEN = '0123456789abcdef0123456789abcdef';

const writeText = vi.fn();

const makeStudyset = (overrides: Partial<Studyset> = {}) =>
    ({
        studysetUUID: ID,
        metadata: { publiclyViewable: false },
        ...overrides,
    }) as unknown as Studyset;

const published = () =>
    makeStudyset({ metadata: { publiclyViewable: true } } as Partial<Studyset>);

const renderDialog = (
    studyset: Studyset | undefined,
    onOpenPublish?: () => void,
    publishEnabled?: boolean
) =>
    render(
        <ThemeProvider theme={theme}>
            <ShareDialog
                open
                onClose={vi.fn()}
                studyset={studyset}
                onOpenPublish={onOpenPublish}
                publishEnabled={publishEnabled}
            />
        </ThemeProvider>
    );

describe('ShareDialog', () => {
    beforeEach(() => {
        writeText.mockReset();
        for (const mutation of [share, unshare]) {
            mutation.mutate.mockReset();
            mutation.isPending = false;
        }
        vi.mocked(toast.success).mockReset();
        vi.mocked(toast.error).mockReset();
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true,
        });
    });

    it('shows the public link for a published set and copies it', async () => {
        writeText.mockResolvedValue(undefined);
        renderDialog(published());
        const url = `${window.location.origin}/view/${ID}`;

        const link = screen.getByLabelText(
            'dialogs.share.linkLabel'
        ) as HTMLInputElement;
        expect(link.value).toBe(url);

        fireEvent.click(
            screen.getByRole('button', { name: 'dialogs.share.copy' })
        );

        expect(writeText).toHaveBeenCalledWith(url);
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'dialogs.share.copied',
                expect.anything()
            )
        );
    });

    it('shows an error toast and selects the link when the clipboard write fails', async () => {
        writeText.mockRejectedValue(new Error('denied'));
        renderDialog(published());
        const link = screen.getByLabelText(
            'dialogs.share.linkLabel'
        ) as HTMLInputElement;

        fireEvent.click(
            screen.getByRole('button', { name: 'dialogs.share.copy' })
        );

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'dialogs.share.copyFailed',
                expect.anything()
            )
        );
        expect(toast.success).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(link);
        expect(link.selectionStart).toBe(0);
        expect(link.selectionEnd).toBe(link.value.length);
    });

    it('shows the publish hint instead of a link for an unpublished set', () => {
        const onOpenPublish = vi.fn();
        renderDialog(makeStudyset(), onOpenPublish);

        expect(screen.getByText('dialogs.share.intro')).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'dialogs.share.copy' })
        ).toBeNull();

        fireEvent.click(
            screen.getByRole('button', { name: 'publish.menuPublish' })
        );
        expect(onOpenPublish).toHaveBeenCalled();
    });

    it('shows the hint without a publish button when publishing is unavailable', () => {
        renderDialog(makeStudyset());

        expect(screen.getByText('dialogs.share.intro')).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: 'publish.menuPublish' })
        ).toBeNull();
    });

    it('says public links are off when the server has publishing off', () => {
        renderDialog(makeStudyset(), undefined, false);

        expect(screen.getByText('dialogs.share.publishingOff')).toBeTruthy();
        expect(screen.queryByText('dialogs.share.intro')).toBeNull();
    });

    it('shows no link for a cached published set once the server has publishing off', () => {
        renderDialog(published(), undefined, false);

        expect(screen.getByText('dialogs.share.publishingOff')).toBeTruthy();
        expect(screen.queryByLabelText('dialogs.share.linkLabel')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'dialogs.share.copy' })
        ).toBeNull();
    });

    it('treats a still-loading empty studyset as unpublished', () => {
        renderDialog({} as Studyset);

        expect(screen.getByText('dialogs.share.intro')).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: 'dialogs.share.copy' })
        ).toBeNull();
    });
});

describe('ShareDialog: anyone with the link', () => {
    const tree = (studyset: Studyset, open = true) => (
        <ThemeProvider theme={theme}>
            <ShareDialog
                open={open}
                onClose={vi.fn()}
                studyset={studyset}
                onOpenPublish={vi.fn()}
                publishEnabled
            />
        </ThemeProvider>
    );
    const set = (listed: boolean, shareToken?: string) =>
        makeStudyset({
            metadata: { publiclyViewable: listed },
            shareToken,
        } as Partial<Studyset>);
    const button = (name: string) =>
        screen.queryByRole<HTMLButtonElement>('button', { name });
    const createButton = () => button('dialogs.share.createLink');
    const offButton = () => button('dialogs.share.turnOff');
    const linkField = () =>
        screen.queryByLabelText<HTMLInputElement>('dialogs.share.anyoneLabel');

    beforeEach(() => {
        writeText.mockReset();
        for (const mutation of [share, unshare]) {
            mutation.mutate.mockReset();
            mutation.isPending = false;
        }
    });

    it.each([
        ['private', false, undefined],
        ['shared by link only', false, TOKEN],
        ['on Explore only', true, undefined],
        ['on Explore and shared by link', true, TOKEN],
    ] as const)('%s: shows both switches as they are', (_name, listed, token) => {
        render(tree(set(listed, token)));

        const publicLink = screen.queryByLabelText<HTMLInputElement>(
            'dialogs.share.linkLabel'
        );
        expect(publicLink?.value.endsWith(`/view/${ID}`)).toBe(
            listed ? true : undefined
        );
        expect(linkField()?.value.endsWith(`/view/${TOKEN}`)).toBe(
            token ? true : undefined
        );
        expect(!!createButton()).toBe(!token);
        expect(!!offButton()).toBe(!!token);
        expect(!!button('publish.menuPublish')).toBe(!listed && !token);
        const note = listed
            ? 'listedNote'
            : token
              ? 'anyoneNote'
              : 'intro';
        expect(screen.getByText(`dialogs.share.${note}`)).toBeTruthy();
    });

    it('copies the link with the token', () => {
        writeText.mockResolvedValue(undefined);
        render(tree(set(false, TOKEN)));
        fireEvent.click(button('dialogs.share.copy')!);
        expect(writeText).toHaveBeenCalledWith(
            `${window.location.origin}/view/${TOKEN}`
        );
    });

    it.each([true, false])(
        'moves focus to the new link once it is there, then back (listed: %s)',
        (listed) => {
            const { rerender } = render(tree(set(listed)));
            fireEvent.click(createButton()!);
            expect(share.mutate.mock.calls[0]?.[0]).toEqual({
                studysetUUID: ID,
            });
            share.isPending = true;
            rerender(tree(set(listed)));
            expect(createButton()?.disabled).toBe(true);
            rerender(tree(set(listed, TOKEN)));
            expect(document.activeElement).not.toBe(linkField());
            share.isPending = false;
            rerender(tree(set(listed, TOKEN)));
            expect(document.activeElement).toBe(linkField());

            fireEvent.click(offButton()!);
            expect(unshare.mutate.mock.calls[0]?.[0]).toEqual({
                studysetUUID: ID,
            });
            rerender(tree(set(listed)));
            expect(document.activeElement).toBe(createButton());
        }
    );

    it('leaves focus alone when the link changes by itself', () => {
        const { rerender } = render(tree(set(false)));
        rerender(tree(set(false, TOKEN)));
        expect(document.activeElement).not.toBe(linkField());
    });

    it.each([
        [
            'licenseConflict',
            new PublishStudysetError(400, [{ code: 'licenseConflict' }]),
        ],
        ['hidden', new PublishStudysetError(400, [{ code: 'hidden' }])],
        ['generic', new PublishStudysetError(500, [])],
        ['generic', new Error('offline')],
    ])('says why no link was made: %s', (code, error) => {
        const { rerender } = render(tree(set(false)));
        fireEvent.click(createButton()!);
        act(() => share.mutate.mock.calls[0]?.[1].onError?.(error));
        expect(screen.getByRole('alert').textContent).toBe(
            `dialogs.share.errors.${code}`
        );
        // A later change doesn't pull focus for the failed attempt.
        rerender(tree(set(false, TOKEN)));
        expect(document.activeElement).not.toBe(linkField());
        // Reopening starts clean.
        rerender(tree(set(false), false));
        rerender(tree(set(false)));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('says when a link is turned off, and when it could not be', () => {
        render(tree(set(false, TOKEN)));
        fireEvent.click(offButton()!);
        const callbacks = unshare.mutate.mock.calls[0]?.[1];
        act(() => callbacks?.onSuccess?.());
        expect(toast.success).toHaveBeenCalledWith(
            'dialogs.share.linkOff',
            expect.anything()
        );
        act(() => callbacks?.onError?.(new Error('offline')));
        expect(screen.getByRole('alert').textContent).toBe(
            'dialogs.share.errors.generic'
        );
    });

    it('offers no link before a set has loaded or while publishing is unknown', () => {
        renderDialog({} as Studyset, undefined, true);
        expect(createButton()).toBeNull();
        renderDialog(set(false));
        expect(createButton()).toBeNull();
    });
});
