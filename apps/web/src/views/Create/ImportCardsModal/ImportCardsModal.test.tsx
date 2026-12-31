// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import {
    render,
    screen,
    fireEvent,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import {
    bookCredit,
    bookCredits,
    PHRASEBOOK_CREDIT,
    SPANISH_CREDIT,
} from '../../../testing/textbookCredits';
import ImportCardsModal from './ImportCardsModal';
import { Card } from 'shared/types';
import { createLightTheme } from 'shared/theme/themes';

const theme = createLightTheme();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// react-router-dom is mocked wholesale (not via vi.importActual) because
// this repo's react-router-dom@7 currently pulls in an internal
// react-router@8 dependency that requires a React 19 export (useOptimistic)
// not present in this app's React 18 - loading the real package throws in
// the jsdom test environment. AppStyles.tsx (imported transitively via
// StyledDialogActions) uses `Link` for styling only, never rendered here.
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), warning: vi.fn() },
}));

const parseApkgMock = vi.fn();
vi.mock('utilities/ankiApkg', () => ({
    parseApkg: (...args: unknown[]) => parseApkgMock(...args),
    MAX_APKG_BYTES: 50 * 1024 * 1024,
}));

const makeCard = (term: string, definition: string): Card => ({
    term,
    definition,
    cardUUID: `${term}-uuid`,
    categories: [],
    files: [],
    notes: [],
    important: false,
});

const renderModal = (
    props?: Partial<React.ComponentProps<typeof ImportCardsModal>>
) => {
    const setShowImportModal = vi.fn();
    const onImportCards = vi.fn();
    render(
        <ThemeProvider theme={theme}>
            <ImportCardsModal
                setShowImportModal={setShowImportModal}
                onImportCards={onImportCards}
                {...props}
            />
        </ThemeProvider>
    );
    return { setShowImportModal, onImportCards };
};

const pasteQuizletText = (text: string) => {
    fireEvent.click(
        screen.getByRole('button', { name: 'create.formatQuizlet' })
    );
    const textarea = screen.getByPlaceholderText(
        'create.pastePlaceholderQuizlet'
    );
    fireEvent.change(textarea, { target: { value: text } });
};

describe('ImportCardsModal preview step', () => {
    beforeEach(() => {
        parseApkgMock.mockReset();
    });

    it('shows a preview table after parsing instead of importing immediately', async () => {
        const { onImportCards } = renderModal();

        pasteQuizletText(
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material'
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));

        expect(await screen.findByRole('table')).toBeTruthy();
        expect(screen.getByText('Mitochondria')).toBeTruthy();
        expect(screen.getByText('DNA')).toBeTruthy();
        expect(onImportCards).not.toHaveBeenCalled();
    });

    it('imports only the confirmed rows from the preview', async () => {
        const { onImportCards, setShowImportModal } = renderModal();

        pasteQuizletText(
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material'
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        const dnaRow = screen.getByText('DNA').closest('tr');
        expect(dnaRow).not.toBeNull();
        fireEvent.click(within(dnaRow as HTMLElement).getByRole('checkbox'));

        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );

        expect(onImportCards).toHaveBeenCalledTimes(1);
        const imported = onImportCards.mock.calls[0]?.[0] as Card[];
        expect(imported.map((c) => c.term)).toEqual(['Mitochondria']);
        expect(setShowImportModal).toHaveBeenCalledWith(false);
    });

    it('gives JSON cards new cardUUIDs', async () => {
        const { onImportCards } = renderModal();

        fireEvent.change(
            screen.getByPlaceholderText(/create\.pasteJsonPlaceholder/),
            { target: { value: JSON.stringify([makeCard('DNA', 'Genetic')]) } }
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');
        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );

        const [imported] = onImportCards.mock.calls[0]?.[0] as Card[];
        expect(imported?.term).toBe('DNA');
        expect(imported?.cardUUID).toBeTruthy();
        expect(imported?.cardUUID).not.toBe('DNA-uuid');
    });

    describe('import-completed event', () => {
        afterEach(() => {
            vi.unstubAllGlobals();
        });

        it('tracks a confirmed import with its format', async () => {
            const track = vi.fn();
            vi.stubGlobal('umami', { track });
            renderModal();

            pasteQuizletText('Mitochondria\tThe powerhouse of the cell');
            fireEvent.click(
                screen.getByRole('button', { name: 'create.preview' })
            );
            await screen.findByRole('table');
            expect(track).not.toHaveBeenCalled();

            fireEvent.click(
                screen.getByRole('button', {
                    name: /create\.previewImportCount/,
                })
            );

            expect(track).toHaveBeenCalledTimes(1);
            expect(track).toHaveBeenCalledWith('import-completed', {
                format: 'quizlet',
                sets: 1,
                mode: 'append',
            });
        });
    });

    it('disables the confirm button when every row is deselected', async () => {
        renderModal();

        pasteQuizletText(
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material'
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        const selectAll = screen.getByRole('checkbox', {
            name: 'create.previewSelectAll',
        });
        fireEvent.click(selectAll);

        const confirmButton = screen.getByRole('button', {
            name: 'create.previewNoneSelected',
        }) as HTMLButtonElement;
        expect(confirmButton.disabled).toBe(true);
    });

    it('flags and deselects cards whose term already exists in the set', async () => {
        const { onImportCards } = renderModal({
            existingCards: [makeCard('DNA', 'existing definition')],
        });

        pasteQuizletText(
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material'
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        expect(screen.getByText('create.previewDuplicate')).toBeTruthy();

        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );

        const imported = onImportCards.mock.calls[0]?.[0] as Card[];
        expect(imported.map((c) => c.term)).toEqual(['Mitochondria']);
    });

    it('unticks an exact repeat within the batch but keeps chip-only matches', async () => {
        const { onImportCards } = renderModal({
            existingCards: [makeCard('perro', 'dog')],
        });

        pasteQuizletText(
            [
                'Osmosis\tWater through a membrane',
                'osmosis\tWater through a membrane',
                'bank\tside of a river',
                'bank\tplace for money',
                'dog\tperro',
                'Photosynthsis\tHow plants make sugar',
                'Photosynthesis\tHow plants make sugar',
            ].join('\n')
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        expect(
            screen.getAllByText('create.previewDuplicateInBatch')
        ).toHaveLength(1);
        expect(
            screen.getAllByText('create.previewPossibleDuplicate')
        ).toHaveLength(2);
        expect(
            screen.getAllByText('create.previewReversedDuplicate')
        ).toHaveLength(1);

        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );

        const imported = onImportCards.mock.calls[0]?.[0] as Card[];
        expect(imported.map((c) => c.term)).toEqual([
            'Osmosis',
            'bank',
            'bank',
            'dog',
            'Photosynthsis',
            'Photosynthesis',
        ]);
    });

    it('returns to the editor with the source text intact when Back is clicked', async () => {
        renderModal();

        pasteQuizletText(
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material'
        );
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        fireEvent.click(
            screen.getByRole('button', { name: 'create.previewBack' })
        );

        const textarea = screen.getByPlaceholderText(
            'create.pastePlaceholderQuizlet'
        ) as HTMLTextAreaElement;
        expect(textarea.value).toContain('Mitochondria');
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('surfaces a parse error without entering the preview step', async () => {
        renderModal();

        pasteQuizletText('this row has no separator at all');
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));

        expect(
            await screen.findByText(/No rows contained the chosen separator/)
        ).toBeTruthy();
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('lists rows that failed to parse beside the preview', async () => {
        const { onImportCards } = renderModal();

        pasteQuizletText('Mitochondria\tPowerhouse\nno tab here\nalso bad');
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');

        expect(screen.getByText('create.previewRowErrors')).toBeTruthy();
        expect(screen.getByText('no tab here')).toBeTruthy();
        expect(screen.getByText('also bad')).toBeTruthy();
        expect(screen.getAllByText('create.rowErrorNoSeparator')).toHaveLength(
            2
        );
        expect(screen.getAllByText('create.rowErrorRow')).toHaveLength(2);

        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );
        const imported = onImportCards.mock.calls[0]?.[0] as Card[];
        expect(imported.map((c) => c.term)).toEqual(['Mitochondria']);
    });

    it('parses CSV when the CSV separator is chosen and hides the row separator', async () => {
        renderModal();

        pasteQuizletText('Paris,"Capital, France"');
        expect(
            screen.getByRole('combobox', { name: 'create.rowSeparatorLabel' })
        ).toBeTruthy();

        fireEvent.mouseDown(
            screen.getByRole('combobox', { name: 'create.termDefSeparator' })
        );
        fireEvent.click(
            within(screen.getByRole('listbox')).getByRole('option', {
                name: 'create.sepCsv',
            })
        );

        expect(
            screen.queryByRole('combobox', {
                name: 'create.rowSeparatorLabel',
                hidden: true,
            })
        ).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');
        expect(screen.getByText('Capital, France')).toBeTruthy();
    });

    it('switches to CSV when a .csv file is uploaded', async () => {
        renderModal();

        fireEvent.click(
            screen.getByRole('button', { name: 'create.formatQuizlet' })
        );
        const input = document.querySelector(
            'input[type="file"]'
        ) as HTMLInputElement;
        fireEvent.change(input, {
            target: {
                files: [new File(['Paris,"Capital, France"'], 'set.csv')],
            },
        });

        const textarea = screen.getByPlaceholderText(
            'create.pastePlaceholderQuizlet'
        ) as HTMLTextAreaElement;
        await waitFor(() => expect(textarea.value).toContain('Paris'));
        expect(
            screen.getByRole('combobox', { name: 'create.termDefSeparator' })
                .textContent
        ).toBe('create.sepCsv');

        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');
        expect(screen.getByText('Capital, France')).toBeTruthy();
    });

    it('goes back to the tab separator when a .txt follows a .csv upload', async () => {
        renderModal();

        fireEvent.click(
            screen.getByRole('button', { name: 'create.formatQuizlet' })
        );
        const input = document.querySelector(
            'input[type="file"]'
        ) as HTMLInputElement;
        const separator = () =>
            screen.getByRole('combobox', { name: 'create.termDefSeparator' })
                .textContent;

        fireEvent.change(input, {
            target: { files: [new File(['a,b'], 'set.csv')] },
        });
        await waitFor(() => expect(separator()).toBe('create.sepCsv'));

        fireEvent.change(input, {
            target: { files: [new File(['Hello, world\tHi'], 'set.txt')] },
        });
        await waitFor(() => expect(separator()).toBe('create.sepTab'));

        const textarea = screen.getByPlaceholderText(
            'create.pastePlaceholderQuizlet'
        ) as HTMLTextAreaElement;
        await waitFor(() => expect(textarea.value).toContain('Hello'));
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');
        expect(screen.getByText('Hello, world')).toBeTruthy();
    });

    it('passes on the textbook credits of a downloaded set', async () => {
        const credits = bookCredits(1);
        const { onImportCards } = renderModal();
        fireEvent.change(screen.getByRole('textbox'), {
            target: {
                value: JSON.stringify({
                    cards: [{ term: 'a', definition: 'b' }],
                    credits,
                }),
            },
        });
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        await screen.findByRole('table');
        fireEvent.click(
            screen.getByRole('button', { name: /create\.previewImportCount/ })
        );
        expect(onImportCards).toHaveBeenCalledWith(
            expect.anything(),
            credits,
            {}
        );
    });

    const BIOLOGY = bookCredit('biology-2e');
    it.each([
        ['warns when', [BIOLOGY], [PHRASEBOOK_CREDIT], true],
        [
            'warns when the file alone has both:',
            undefined,
            [BIOLOGY, PHRASEBOOK_CREDIT],
            true,
        ],
        ['has no warning when', [SPANISH_CREDIT], [PHRASEBOOK_CREDIT], false],
        [
            'warns when the set has both:',
            [BIOLOGY, PHRASEBOOK_CREDIT],
            [BIOLOGY],
            true,
        ],
        [
            'has no warning for plain cards:',
            [BIOLOGY, PHRASEBOOK_CREDIT],
            undefined,
            false,
        ],
    ])(
        '%s licenses would conflict',
        async (_name, existingCredits, credits, warns) => {
            const { onImportCards } = renderModal({ existingCredits });
            fireEvent.change(screen.getByRole('textbox'), {
                target: {
                    value: JSON.stringify({
                        cards: [{ term: 'a', definition: 'b' }],
                        credits,
                    }),
                },
            });
            fireEvent.click(
                screen.getByRole('button', { name: 'create.preview' })
            );
            await screen.findByRole('table');
            const status = screen.getByRole('status').textContent;
            // Once on the screen and once for screen readers.
            expect(
                screen.queryAllByText(/create\.importLicenseConflict/)
            ).toHaveLength(warns ? 2 : 0);
            expect(status?.includes('create.importLicenseConflict')).toBe(
                warns
            );
            fireEvent.click(
                screen.getByRole('button', {
                    name: /create\.previewImportCount/,
                })
            );
            expect(onImportCards).toHaveBeenCalledTimes(1);
        }
    );
});
