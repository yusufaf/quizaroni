// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import type { Card, CardFileMetadata } from 'shared/types';
import { addFileToCard } from 'shared/utilities/createUtils';
import TestCardInput from '../../../testing/TestCardInput';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { number?: number; count?: number }) => {
            const n = o?.number ?? o?.count;
            return n === undefined ? k : `${k}:${n}`;
        },
    }),
}));
const toast = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
}));
vi.mock('react-toastify', () => ({ toast }));
const router = vi.hoisted(() => ({ id: 'set-1' as string | undefined }));
vi.mock('react-router-dom', () => ({
    Link: () => null,
    useParams: () => ({ id: router.id }),
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));
vi.mock('./NewCardHeader', () => ({ default: () => null }));

const image = (pageId: number) => ({
    pageId,
    title: `Leaf ${pageId}`,
    imageUrl: `https://upload.wikimedia.org/${pageId}.png`,
    width: 330,
    height: 200,
    credit: {
        provider: 'wikimedia',
        title: `Leaf ${pageId}`,
        author: 'Ada',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
        sourceUrl: `https://commons.wikimedia.org/?curid=${pageId}`,
    },
});

type Reply = () => Response | Promise<Response>;
const page = (ids: number[], nextCursor?: string) => () =>
    Response.json({ images: ids.map(image), nextCursor });
const hiddenPage = (ids: number[], nextCursor?: string) => () =>
    Response.json({ images: ids.map(image), nextCursor, hidden: true });
const busy = () => Response.json({}, { status: 503 });
const stored = (name: string) => () =>
    Response.json({
        key: `set-1/${name}`,
        name,
        signedURL: `/files/${name}`,
        size: 10,
        association: 'definition',
        credit: image(1).credit,
        attached: true,
    });

let enabled: boolean;
let searches: Reply[];
let imports: Reply[];
let searchCalls: URL[];
let importBodies: Record<string, unknown>[];
let reports: Reply[];
let reportBodies: unknown[];
const onFileAttached = vi.fn();
const finishUpload = vi.fn();
const onUploadStart = vi.fn(() => finishUpload);
const setCreatedSetCards = vi.fn();

beforeEach(() => {
    enabled = true;
    searches = [];
    imports = [];
    searchCalls = [];
    importBodies = [];
    reports = [];
    reportBodies = [];
    router.id = 'set-1';
    vi.clearAllMocks();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init?: RequestInit) => {
            const url = new URL(input, 'http://localhost');
            if (url.pathname === '/api/images/status') {
                return Response.json({ enabled });
            }
            if (url.pathname === '/api/images/search') {
                searchCalls.push(url);
                return searches.shift()!();
            }
            if (url.pathname === '/api/images/import') {
                importBodies.push(JSON.parse(String(init?.body)));
                return imports.shift()!();
            }
            if (url.pathname === '/api/images/report') {
                reportBodies.push(JSON.parse(String(init?.body)));
                return reports.shift()!();
            }
            throw new Error(`Unexpected request: ${url.pathname}`);
        })
    );
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const card: Card = {
    ...EMPTY_CARD,
    cardUUID: 'card-1',
    term: 'photosynthesis',
};
const imageButton = (side: 'Term' | 'Definition') =>
    screen.getByRole('button', { name: `create.addImageTo${side}:3` });

const renderCard = async () => {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ThemeProvider theme={createLightTheme()}>
                <TestCardInput
                    card={card}
                    getActionsStack={() => []}
                    getCreatedSetCards={() => [card]}
                    index={2}
                    isLast
                    onColorChange={vi.fn()}
                    onFileAttached={onFileAttached}
                    onUploadStart={onUploadStart}
                    setActionsStack={vi.fn()}
                    setCreatedSetCards={setCreatedSetCards}
                    updateCardValue={vi.fn()}
                />
            </ThemeProvider>
        </QueryClientProvider>
    );
    if (enabled) {
        await waitFor(() =>
            expect(imageButton('Term').getAttribute('aria-haspopup')).toBe(
                'menu'
            )
        );
    } else {
        await waitFor(() => expect(fetch).toHaveBeenCalled());
        await act(async () => undefined);
    }
};

const openDialog = async (side: 'Term' | 'Definition' = 'Definition') => {
    await renderCard();
    imageButton(side).focus();
    fireEvent.click(imageButton(side));
    fireEvent.click(
        screen.getByRole('menuitem', { name: 'imageSearch.title' })
    );
    return screen.findByRole('dialog');
};
const submit = () =>
    fireEvent.submit(screen.getByRole('search') as unknown as HTMLFormElement);
const status = () => screen.getByRole('status').textContent;
const result = (id: number) =>
    screen.findByRole('button', { name: new RegExp(`Leaf ${id} ?CC BY 4.0`) });

it('uploads directly when the server has search off', async () => {
    enabled = false;
    await renderCard();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    fireEvent.click(imageButton('Term'));
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
});

it.each(['Term', 'Definition'] as const)(
    'asks to save a new set first when its %s image button has no menu',
    async (side) => {
        enabled = false;
        router.id = undefined;
        await renderCard();
        const openPicker = vi.spyOn(HTMLInputElement.prototype, 'click');
        fireEvent.click(imageButton(side));

        expect(toast.info).toHaveBeenCalledWith(
            'create.saveSetForImages',
            expect.anything()
        );
        expect(openPicker).not.toHaveBeenCalled();
    }
);

it('asks to save a new set first when an image is dropped on a card', async () => {
    enabled = false;
    router.id = undefined;
    await renderCard();
    fireEvent.drop(imageButton('Term'), {
        dataTransfer: {
            files: [new File(['x'], 'leaf.png', { type: 'image/png' })],
        },
    });

    expect(toast.info).toHaveBeenCalledWith(
        'create.saveSetForImages',
        expect.anything()
    );
    // Long enough for an upload that did start to fail.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(toast.error).not.toHaveBeenCalled();
});

it.each([
    [
        'a video',
        new File(['x'], 'hola.mp4', { type: 'video/mp4' }),
        'create.fileTypeUnsupported',
    ],
    [
        'an empty image',
        new File([], 'leaf.png', { type: 'image/png' }),
        'create.fileEmpty',
    ],
])('refuses %s, picked or dropped', async (_name, bad, message) => {
    enabled = false;
    await renderCard();
    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [bad] } });
    fireEvent.drop(imageButton('Term'), { dataTransfer: { files: [bad] } });

    expect(toast.error.mock.calls).toEqual([[message], [message]]);
    expect(
        vi
            .mocked(fetch)
            .mock.calls.some(([url]) => String(url).includes('/files/'))
    ).toBe(false);
});

it('explains why a set that was never saved takes no images', async () => {
    router.id = undefined;
    await renderCard();
    fireEvent.click(imageButton('Term'));
    for (const item of screen.getAllByRole('menuitem')) {
        expect(item.getAttribute('aria-disabled')).toBe('true');
    }
    expect(screen.getByText('create.saveSetForImages')).toBeTruthy();
});

it('starts with the term and sends nothing until asked', async () => {
    const dialog = await openDialog();
    const field = within(dialog).getByRole('textbox') as HTMLInputElement;
    expect(field.value).toBe('photosynthesis');
    expect(searchCalls).toHaveLength(0);

    searches = [page([1])];
    submit();
    const button = await result(1);
    expect(searchCalls[0]!.searchParams.get('q')).toBe('photosynthesis');
    expect(status()).toBe('imageSearch.resultCount:1');
    expect(button.querySelector('img')!.getAttribute('referrerpolicy')).toBe(
        'no-referrer'
    );
    const source = screen.getByRole('link', { name: /imageCredit.source/ });
    expect(button.contains(source)).toBe(false);
});

it('searches again for animated images only, and keeps focus on the switch', async () => {
    await openDialog();
    const toggle = screen.getByRole('checkbox', {
        name: 'imageSearch.animatedOnly',
    });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(searchCalls).toHaveLength(0);

    searches = [
        page([1], '20'),
        busy,
        () =>
            Response.json({
                images: [
                    {
                        ...image(2),
                        imageUrl: 'https://upload.wikimedia.org/2.gif',
                    },
                ],
            }),
    ];
    submit();
    await result(1);
    expect(searchCalls[0]!.searchParams.has('animated')).toBe(false);
    expect(
        screen.queryByRole('button', { name: 'imageGallery.pauseAnimations' })
    ).toBeNull();
    // Leaves a place to move focus to, which the switch must drop.
    fireEvent.click(
        screen.getByRole('button', { name: 'imageSearch.loadMore' })
    );
    toggle.focus();
    fireEvent.click(toggle);
    await waitFor(() => expect(searchCalls.length).toBeGreaterThan(2));
    await result(2);
    expect(searchCalls[2]!.searchParams.get('animated')).toBe('1');
    expect(searchCalls[2]!.searchParams.get('q')).toBe('photosynthesis');
    expect(document.activeElement).toBe(toggle);
    screen.getByRole('button', { name: 'imageGallery.pauseAnimations' });
});

it('adds the chosen image to the right side and returns focus', async () => {
    await openDialog('Definition');
    searches = [page([1])];
    imports = [stored('leaf')];
    submit();
    fireEvent.click(await result(1));

    await waitFor(() => expect(onFileAttached).toHaveBeenCalledTimes(1));
    expect(importBodies[0]).toMatchObject({
        pageId: 1,
        studysetUUID: 'set-1',
        cardUUID: 'card-1',
        association: 'definition',
    });
    const [cardUUID, file] = onFileAttached.mock.calls[0]!;
    expect(cardUUID).toBe('card-1');
    expect(file).toMatchObject({
        key: 'set-1/leaf',
        association: 'definition',
        credit: { author: 'Ada' },
    });
    expect(file).not.toHaveProperty('attached');
    expect(setCreatedSetCards).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(imageButton('Definition'));
});

it('adds once when clicked twice, and retries under the same id', async () => {
    await openDialog();
    searches = [page([1, 2])];
    imports = [busy, stored('leaf')];
    submit();
    const button = await result(1);
    const other = await result(2);
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(other);
    await waitFor(() => expect(status()).toBe('imageSearch.busy'));
    expect(importBodies).toHaveLength(1);
    expect(finishUpload).toHaveBeenCalledTimes(1);

    fireEvent.click(button);
    await waitFor(() => expect(onFileAttached).toHaveBeenCalledTimes(1));
    expect(importBodies[1]!.importId).toBe(importBodies[0]!.importId);
});

it('still adds an image when the dialog is closed meanwhile', async () => {
    await openDialog();
    let finish!: () => void;
    searches = [page([1])];
    imports = [
        async () => {
            await new Promise<void>((resolve) => (finish = resolve));
            return stored('leaf')();
        },
    ];
    submit();
    fireEvent.click(await result(1));
    await waitFor(() => expect(importBodies).toHaveLength(1));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onUploadStart).toHaveBeenCalledWith(card.cardUUID);
    expect(finishUpload).not.toHaveBeenCalled();

    finish();
    await waitFor(() => expect(onFileAttached).toHaveBeenCalledTimes(1));
    expect(finishUpload).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('imageSearch.added');
});

it('says when the account has no storage left', async () => {
    const full = () =>
        Response.json({ code: 'STORAGE_QUOTA' }, { status: 413 });
    await openDialog();
    searches = [page([1])];
    imports = [full];
    submit();
    fireEvent.click(await result(1));
    await waitFor(() => expect(status()).toBe('errors.storageFull'));
});

it('says so for an upload too', async () => {
    enabled = false;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string) =>
            input.includes('initiate-multipart-upload')
                ? Response.json({ code: 'STORAGE_QUOTA' }, { status: 413 })
                : Response.json({ enabled })
        )
    );
    await renderCard();
    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, {
        target: { files: [new File(['x'], 'x.png', { type: 'image/png' })] },
    });
    await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('errors.storageFull')
    );
});

it('loads more and moves focus to the first new image', async () => {
    await openDialog();
    // Commons can repeat an image on the next page.
    searches = [page([1, 2], '40'), page([2, 3])];
    submit();
    await result(2);
    fireEvent.click(
        screen.getByRole('button', { name: 'imageSearch.loadMore' })
    );
    const added = await result(3);
    expect(searchCalls[1]!.searchParams.get('cursor')).toBe('40');
    await waitFor(() => expect(document.activeElement).toBe(added));
    expect(status()).toBe('imageSearch.resultCount:3');
    expect(
        screen.queryByRole('button', { name: 'imageSearch.loadMore' })
    ).toBeNull();
});

it('offers another try when busy, for a search and for more results', async () => {
    await openDialog();
    searches = [busy, page([1], '40'), busy, page([2])];
    submit();
    const again = () =>
        screen.findByRole('button', { name: 'imageSearch.tryAgain' });
    fireEvent.click(await again());
    await result(1);
    fireEvent.click(
        screen.getByRole('button', { name: 'imageSearch.loadMore' })
    );
    const button = await again();
    expect(status()).toBe('imageSearch.busy');
    fireEvent.click(button);
    await result(2);
    expect(await result(1)).toBeTruthy();
    expect(searchCalls).toHaveLength(4);
});

it('says when offline, when the search fails and when nothing matches', async () => {
    await openDialog();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    searches = [
        () => Promise.reject(new TypeError('Failed to fetch')),
        () => Response.json({}, { status: 502 }),
        page([]),
    ];
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.offline'));
    online.mockReturnValue(true);
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.searchFailed'));
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.noResults'));
});

const loadMore = () =>
    fireEvent.click(
        screen.getByRole('button', { name: 'imageSearch.loadMore' })
    );
const tryAgain = () =>
    screen.findByRole('button', { name: 'imageSearch.tryAgain' });

it('keeps the import id when the dialog is closed and opened again', async () => {
    await openDialog();
    searches = [page([1])];
    imports = [busy, stored('leaf')];
    submit();
    fireEvent.click(await result(1));
    await waitFor(() => expect(status()).toBe('imageSearch.busy'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(imageButton('Definition'));
    fireEvent.click(
        screen.getByRole('menuitem', { name: 'imageSearch.title' })
    );
    await screen.findByRole('dialog');
    submit();
    fireEvent.click(await result(1));
    await waitFor(() => expect(importBodies).toHaveLength(2));
    expect(importBodies[1]!.importId).toBe(importBodies[0]!.importId);
});

it('can still try again when loading more fails after a failed add', async () => {
    await openDialog();
    searches = [page([1], '40'), busy];
    imports = [() => Response.json({}, { status: 502 })];
    submit();
    fireEvent.click(await result(1));
    await waitFor(() => expect(status()).toBe('imageSearch.addFailed'));
    loadMore();
    const button = await tryAgain();
    expect(status()).toBe('imageSearch.busy');
    await waitFor(() => expect(document.activeElement).toBe(button));
});

it('keeps focus in the dialog when loading more adds nothing', async () => {
    await openDialog();
    searches = [page([1], '40'), page([1])];
    submit();
    await result(1);
    loadMore();
    await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('status'))
    );
});

it('does not say nothing was found while there is more to load', async () => {
    await openDialog();
    searches = [page([], '40')];
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.noResultsYet'));
});

it('says when images were hidden, whichever page they were on', async () => {
    await openDialog();
    searches = [hiddenPage([1], '40'), page([2])];
    submit();
    await result(1);
    expect(status()).toBe('imageSearch.resultCount:1 imageSearch.someHidden');
    loadMore();
    await result(2);
    expect(status()).toBe('imageSearch.resultCount:2 imageSearch.someHidden');
});

it('says there is nothing to show when every image was hidden', async () => {
    await openDialog();
    searches = [hiddenPage([], '40'), hiddenPage([])];
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.noResultsYet'));
    loadMore();
    await waitFor(() => expect(status()).toBe('imageSearch.nothingToShow'));
    expect(
        screen.queryByRole('button', { name: 'imageSearch.loadMore' })
    ).toBeNull();
});

const reported = () => Response.json({ status: 'reported' });
const reportButtons = () =>
    screen.getAllByRole('button', { name: 'report.cardLabel' });
/** Opens the confirmation for the image at this place in the list. */
const askToReport = async (index: number) => {
    const button = reportButtons()[index]!;
    button.focus();
    fireEvent.click(button);
    return screen.findByRole('dialog', { name: 'imageSearch.reportTitle' });
};
const confirmReport = (dialog: HTMLElement) =>
    fireEvent.click(
        within(dialog).getByRole('button', { name: 'report.action' })
    );
const reportClosed = () =>
    waitFor(() =>
        expect(
            screen.queryByRole('dialog', { name: 'imageSearch.reportTitle' })
        ).toBeNull()
    );

it('reports an image after asking, and moves focus to the next one', async () => {
    await openDialog();
    searches = [page([1, 2, 3])];
    reports = [reported];
    submit();
    await result(3);
    const dialog = await askToReport(1);
    expect(reportBodies).toEqual([]);
    confirmReport(dialog);
    await reportClosed();

    expect(reportBodies).toEqual([{ pageId: 2 }]);
    expect(toast.success).toHaveBeenCalledWith('report.success');
    expect(screen.queryByRole('button', { name: /Leaf 2/ })).toBeNull();
    expect(document.activeElement).toBe(await result(3));
    expect(status()).toBe('imageSearch.resultCount:2 imageSearch.someHidden');
});

it('moves focus to the status after the last image, which stays gone', async () => {
    await openDialog();
    searches = [page([1])];
    reports = [reported];
    submit();
    await result(1);
    confirmReport(await askToReport(0));
    await reportClosed();
    expect(document.activeElement).toBe(screen.getByRole('status'));
    expect(status()).toBe('imageSearch.nothingToShow');

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(imageButton('Definition'));
    fireEvent.click(
        screen.getByRole('menuitem', { name: 'imageSearch.title' })
    );
    await screen.findByRole('dialog');
    submit();
    await waitFor(() => expect(status()).toBe('imageSearch.nothingToShow'));
    expect(searchCalls).toHaveLength(1);
});

it('keeps a reported image out while more results are loading', async () => {
    await openDialog();
    let finish!: (response: Response) => void;
    searches = [
        page([1, 2], '40'),
        () => new Promise<Response>((resolve) => (finish = resolve)),
        page([3]),
    ];
    reports = [reported];
    submit();
    await result(2);
    loadMore();
    await waitFor(() => expect(searchCalls).toHaveLength(2));
    confirmReport(await askToReport(0));
    await reportClosed();
    await act(async () => finish(page([3])()));
    expect(screen.queryByRole('button', { name: /Leaf 1 ?CC/ })).toBeNull();

    loadMore();
    await result(3);
    expect(await result(2)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Leaf 1 ?CC/ })).toBeNull();
});

it('keeps an image that an admin has already decided to show', async () => {
    await openDialog();
    searches = [page([1])];
    reports = [() => Response.json({ status: 'allowed' })];
    submit();
    await result(1);
    confirmReport(await askToReport(0));
    await reportClosed();
    expect(toast.info).toHaveBeenCalledWith('imageSearch.reportReviewed');
    expect(await result(1)).toBeTruthy();
    expect(status()).toBe('imageSearch.resultCount:1');
});

it('keeps the image when a report is cancelled or fails', async () => {
    await openDialog();
    searches = [page([1, 2])];
    reports = [
        () => Response.json({}, { status: 429 }),
        () => Response.json({}, { status: 500 }),
        () => Promise.reject(new TypeError('Failed to fetch')),
    ];
    submit();
    await result(1);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const dialog = await askToReport(0);
    const alert = () => within(dialog).findByRole('alert');
    confirmReport(dialog);
    expect((await alert()).textContent).toBe('report.rateLimited');
    confirmReport(dialog);
    await waitFor(async () =>
        expect((await alert()).textContent).toBe('report.error')
    );
    online.mockReturnValue(false);
    confirmReport(dialog);
    await waitFor(async () =>
        expect((await alert()).textContent).toBe('imageSearch.offline')
    );

    fireEvent.click(
        within(dialog).getByRole('button', { name: 'buttons.cancel' })
    );
    await reportClosed();
    expect(await result(1)).toBeTruthy();
    expect(document.activeElement).toBe(reportButtons()[0]);
});

it('searches for new words while an earlier search is running', async () => {
    const dialog = await openDialog();
    searches = [() => new Promise<Response>(() => {}), page([5])];
    submit();
    await waitFor(() => expect(searchCalls).toHaveLength(1));
    submit();
    fireEvent.change(within(dialog).getByRole('textbox'), {
        target: { value: 'lion' },
    });
    submit();
    await result(5);
    expect(searchCalls.map((url) => url.searchParams.get('q'))).toEqual([
        'photosynthesis',
        'lion',
    ]);
});

it('adds a file to a card only once', () => {
    const file = {
        key: 'k',
        name: 'leaf',
        association: 'term',
        signedURL: '/f',
        size: 1,
    } as CardFileMetadata;
    const once = addFileToCard([card], card.cardUUID, file);
    expect(addFileToCard(once, card.cardUUID, file)[0]!.files).toHaveLength(1);
});
