// @vitest-environment jsdom
import type { ReactNode } from 'react';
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
import { ThemeProvider } from '@mui/material/styles';
import type { Card } from 'shared/types';
import type { ImportMedia } from 'shared/utilities/ankiMedia';
import { createLightTheme } from 'shared/theme/themes';
import { cardMedia } from '../../../testing/ankiPackage';
import ImportFlow, { type ImportPreview } from './ImportFlow';

const theme = createLightTheme();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) =>
            options ? `${key} ${Object.values(options).join(' ')}` : key,
    }),
}));
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

const parseApkgMock = vi.fn();
vi.mock('utilities/ankiApkg', () => ({
    parseApkg: (...args: unknown[]) => parseApkgMock(...args),
    MAX_APKG_BYTES: 1024,
}));

const card = (term: string, definition: string, cardUUID: string): Card => ({
    term,
    definition,
    cardUUID,
    categories: [],
    files: [],
    notes: [],
    important: false,
});

const result = (cards: Card[], media: Partial<ImportMedia> = {}) => ({
    cards,
    decks: [{ id: 1, name: 'Default', cards }],
    media: { files: new Map(), skipped: [], ...media },
    reverseCardCount: 0,
    imageOcclusionSkipped: 0,
});

const SKIPPED: ImportMedia['skipped'] = [
    {
        cardUUID: 'a',
        label: 'France',
        files: [
            { name: 'map.svg', reason: 'unsupported' },
            { name: 'gone.png', reason: 'missing' },
        ],
    },
    {
        cardUUID: null,
        label: 'Spain',
        files: [{ name: 'es.svg', reason: 'unsupported' }],
    },
];

let preview: ImportPreview | null = null;

const renderCreate = () =>
    render(
        <ThemeProvider theme={theme}>
            <ImportFlow
                mode="create"
                renderConfirm={(next) => {
                    preview = next;
                    return null;
                }}
            />
        </ThemeProvider>
    );

const drop = (name: string, content = 'zip') => {
    const file = new File([content], name);
    fireEvent.drop(screen.getByRole('button', { name: /import\.dropPrompt/ }), {
        dataTransfer: { files: { length: 1, item: () => file } },
    });
};

const previewAppended = async () => {
    render(
        <ThemeProvider theme={theme}>
            <ImportFlow mode="append" onImport={vi.fn()} />
        </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'create.formatApkg' }));
    fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [new File(['zip'], 'deck.apkg')] },
    });
    fireEvent.click(
        await screen.findByRole('button', { name: 'create.preview' })
    );
};

const listed = () =>
    screen.getAllByRole('listitem').map((item) => item.textContent);

const LISTED = [
    'France map.svg (create.mediaReasonUnsupported), gone.png (create.mediaReasonMissing)',
    'Spain es.svg (create.mediaReasonUnsupported) create.mediaCardLeftOut',
];

beforeEach(() => {
    preview = null;
    parseApkgMock.mockReset();
});
afterEach(cleanup);

describe('ImportFlow media on the import page', () => {
    it('counts the files of the ticked cards and passes them on', async () => {
        const files = new Map([
            ['a', cardMedia('term', 'a.png', 'b.png')],
            ['b', cardMedia('definition', 'c.png')],
        ]);
        parseApkgMock.mockResolvedValue(
            result([card('cat', 'x', 'a'), card('dog', 'y', 'b')], { files })
        );
        renderCreate();
        drop('deck.apkg');
        await screen.findByText('create.apkgMediaFound 3');
        expect(parseApkgMock.mock.calls[0]![1]).toEqual({
            reversedCards: false,
            includeMedia: true,
        });
        expect(preview!.media!.files).toBe(files);
        expect(screen.getByText('a.png, b.png')).toBeTruthy();
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toContain(
                'create.apkgMediaFound 3'
            )
        );

        fireEvent.click(
            screen.getByRole('checkbox', {
                name: 'create.previewSelectCard cat',
            })
        );
        expect(screen.getByText('create.apkgMediaFound 1')).toBeTruthy();
    });

    it('names the row of a card without text after its file', async () => {
        parseApkgMock.mockResolvedValue(
            result([card('', 'cat', 'a'), card('', '', 'b')], {
                files: new Map([
                    ['a', cardMedia('term', 'a.png')],
                    ['b', cardMedia('term', 'b.png')],
                ]),
            })
        );
        renderCreate();
        drop('deck.apkg');
        await screen.findByRole('table');
        ['cat', 'b.png'].forEach((name) =>
            expect(
                screen.getByRole('checkbox', {
                    name: `create.previewSelectCard ${name}`,
                })
            ).toBeTruthy()
        );
    });

    it('keeps cards ticked that differ only in their picture', async () => {
        parseApkgMock.mockResolvedValue(
            result([card('Name it', 'cat', 'a'), card('Name it', 'cat', 'b')], {
                files: new Map([
                    ['a', cardMedia('term', 'a.png')],
                    ['b', cardMedia('term', 'b.png')],
                ]),
            })
        );
        renderCreate();
        drop('deck.apkg');
        await screen.findByRole('table');
        expect(preview!.cards).toHaveLength(2);
    });

    it('names the cards that lose files, with the reason', async () => {
        parseApkgMock.mockResolvedValue(
            result([card('France', 'Paris', 'a')], { skipped: SKIPPED })
        );
        renderCreate();
        drop('deck.apkg');
        expect(
            await screen.findByText('create.apkgMediaSkipped 2')
        ).toBeTruthy();
        expect(listed()).toEqual(LISTED);
    });

    it('lists the cards when none could be imported, until the next file', async () => {
        parseApkgMock.mockResolvedValue({
            ...result([], { skipped: SKIPPED }),
            error: 'none',
            errorKey: 'noCards',
        });
        renderCreate();
        drop('deck.apkg');
        expect((await screen.findByRole('alert')).textContent).toBe(
            'create.apkgNoCards'
        );
        expect(listed()).toEqual(LISTED);

        drop('photo.xyz', '\u0000');
        await waitFor(() =>
            expect(screen.queryByText('create.apkgMediaSkipped 2')).toBeNull()
        );
    });
});

describe('ImportFlow media in the editor', () => {
    it('leaves media out but names the cards', async () => {
        parseApkgMock.mockResolvedValue(
            result([card('France', 'Paris', 'a')], {
                skipped: [
                    {
                        cardUUID: 'a',
                        label: 'France',
                        files: [{ name: 'fr.png', reason: 'notImported' }],
                    },
                ],
            })
        );
        await previewAppended();
        await screen.findByText('create.apkgMediaSkipped 1');
        expect(listed()).toEqual(['France fr.png']);
        expect(parseApkgMock.mock.calls[0]![1]).toEqual({
            reversedCards: false,
            includeMedia: false,
        });
    });
});
