// @vitest-environment jsdom
import { StrictMode } from 'react';
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import en from 'i18n/locales/en/common.json';
import { createLightTheme } from 'shared/theme/themes';
import type { CreateStudysetResponse } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import type { NewStudyset } from 'state/api/studysetsAPI';
import { useImportSetsStore } from 'state/stores/importSets';
import Import from './Import';

const createSet = vi.hoisted(() => vi.fn());
vi.mock('state/api/studysetsAPI', () => ({
    useCreateStudyset: () => ({ mutateAsync: createSet }),
    useGetAllStudysets: () => ({
        data: { studysets: [] },
        isFetching: false,
        isError: false,
        isPaused: false,
    }),
}));
vi.mock('state/api/textbooksAPI', () => ({
    useTextbooksEnabled: () => false,
}));
vi.mock('utilities/ankiApkg', () => ({
    parseApkg: vi.fn(),
    MAX_APKG_BYTES: 100 * 1024 * 1024,
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-toastify', () => ({ toast: toastMock }));

const ok = (set: NewStudyset) =>
    ({
        studyset: { studysetUUID: set.studysetUUID },
    }) as CreateStudysetResponse;

const ViewStub = () => {
    const { pathname, state } = useLocation();
    return (
        <p>
            opened {pathname} {JSON.stringify(state)}
        </p>
    );
};

const theme = createLightTheme();
const renderPage = () =>
    render(
        <StrictMode>
            <ThemeProvider theme={theme}>
                <MemoryRouter initialEntries={['/import']}>
                    <Routes>
                        <Route path="/import" element={<Import />} />
                        <Route path="/view/:id" element={<ViewStub />} />
                        <Route path="/" element={<p>home</p>} />
                    </Routes>
                </MemoryRouter>
            </ThemeProvider>
        </StrictMode>
    );

const click = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));

const previewText = async (text: string) => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Text to import' }), {
        target: { value: text },
    });
    click('Preview');
    await screen.findByRole('textbox', { name: 'Set title' });
};
// Two sets' worth.
const bigText = Array.from(
    { length: 600 },
    (_, i) => `${i}\t${'x'.repeat(880)}`
).join('\n');

beforeAll(async () => {
    await i18next.use(initReactI18next).init({
        lng: 'en',
        resources: { en: { common: en } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    createSet.mockReset();
    createSet.mockImplementation(async (set: NewStudyset) => ok(set));
    useImportSetsStore.setState({
        status: 'idle',
        format: null,
        origin: null,
        items: [],
    });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('Import page', () => {
    it('shows the steps and how to export from other apps', () => {
        renderPage();
        expect(document.title).toBe('Quizaroni | Import');
        expect(
            screen.getByRole('heading', { level: 1, name: 'Import cards' })
        ).toBeTruthy();
        for (const name of ['Quizlet', 'Anki', 'Obsidian']) {
            expect(
                screen.getByRole('heading', { level: 3, name })
            ).toBeTruthy();
        }
    });

    it('opens the page of a single new set', async () => {
        renderPage();
        await previewText('DNA\tacid');
        fireEvent.change(screen.getByRole('textbox', { name: 'Set title' }), {
            target: { value: 'Biology' },
        });
        click('Create set');

        const opened = await screen.findByText(/^opened/);
        expect(createSet).toHaveBeenCalledOnce();
        const set = createSet.mock.calls[0]![0] as NewStudyset;
        expect(set).toMatchObject({ title: 'Biology', labels: [] });
        expect(opened.textContent).toBe(
            `opened /view/${set.studysetUUID} {"saved":true}`
        );
        // So the next visit starts afresh.
        expect(useImportSetsStore.getState().status).toBe('idle');
        expect(toastMock.success).not.toHaveBeenCalled();
    });

    it('restores a set from an account download', async () => {
        const { container } = renderPage();
        const download = {
            format: 'quizaroni-user-data',
            studysets: [
                {
                    title: 'Biology',
                    labels: ['School'],
                    categories: ['Cells'],
                    favorited: true,
                    cards: [{ term: 'DNA', definition: '', files: [{}, {}] }],
                },
            ],
        };
        fireEvent.change(container.querySelector('input[type="file"]')!, {
            target: {
                files: [new File([JSON.stringify(download)], 'data.json')],
            },
        });
        expect(
            await screen.findByText(
                "2 image and audio files won't be restored",
                { selector: '.MuiAlert-message' }
            )
        ).toBeTruthy();
        click('Create set');

        await screen.findByText(/^opened/);
        expect(createSet).toHaveBeenCalledOnce();
        expect(createSet.mock.calls[0]![0]).toMatchObject({
            title: 'Biology',
            labels: ['School'],
            categories: ['Cells'],
            favorited: true,
            cards: [{ term: 'DNA', definition: '', files: [] }],
        });
    });

    it('ends on the results when there are several', async () => {
        renderPage();
        await previewText(bigText);
        click('Create 2 sets');

        const heading = await screen.findByRole('heading', {
            name: 'Created 2 sets',
        });
        expect(document.activeElement).toBe(heading);
        const links = screen.getAllByRole('link', { name: /Imported set/ });
        expect(links.map((link) => link.getAttribute('href'))).toEqual(
            createSet.mock.calls.map(
                ([set]) => `/view/${(set as NewStudyset).studysetUUID}`
            )
        );
        expect(screen.getAllByText('300 Cards')).toHaveLength(2);
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

        click('Import more');
        expect(
            screen.getByRole('button', { name: /Drop a file here/ })
        ).toBeTruthy();
    });

    it('retries what failed, unless offline', async () => {
        createSet.mockRejectedValueOnce(new Error('nope'));
        renderPage();
        await previewText(bigText);
        click('Create 2 sets');
        await screen.findByRole('heading', { name: 'Created 1 set' });
        expect(screen.getByText("1 set wasn't created")).toBeTruthy();

        const onLine = vi
            .spyOn(window.navigator, 'onLine', 'get')
            .mockReturnValue(false);
        click('Try again');
        expect(screen.getByText(/You're offline/)).toBeTruthy();
        expect(createSet).toHaveBeenCalledTimes(2);

        onLine.mockReturnValue(true);
        click('Try again');
        const heading = await screen.findByRole('heading', {
            name: 'Created 2 sets',
        });
        expect(document.activeElement).toBe(heading);
        expect(createSet).toHaveBeenCalledTimes(3);
    });

    it('never says to try again when a set is too large', async () => {
        createSet.mockRejectedValue(new HttpError(413, 'too large'));
        renderPage();
        await previewText('DNA\tacid');
        click('Create set');
        await screen.findByRole('heading', {
            name: "Couldn't create your sets",
        });
        expect(screen.getByText(/This set is too large to save/)).toBeTruthy();
        expect(screen.queryByText(/try again/i)).toBeNull();
    });

    it('says when the account has too many sets, and can try again', async () => {
        createSet.mockRejectedValue(
            new HttpError(413, 'refused', '{"code":"SET_LIMIT"}')
        );
        renderPage();
        await previewText('DNA\tacid');
        click('Create set');
        expect(
            await screen.findByText(/reached the limit of study sets/)
        ).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it('picks up the progress when it is opened again', async () => {
        const finish: (() => void)[] = [];
        createSet.mockImplementation(
            (set: NewStudyset) =>
                new Promise((resolve) => finish.push(() => resolve(ok(set))))
        );
        const { unmount } = renderPage();
        await previewText(bigText);
        click('Create 2 sets');
        expect(document.activeElement?.textContent).toBe('Creating your sets');
        unmount();

        await act(async () => finish[0]!());
        renderPage();
        expect(screen.getByRole('status').textContent).toBe(
            'Creating set 2 of 2'
        );
        await act(async () => finish[1]!());
        expect(
            await screen.findByRole('heading', { name: 'Created 2 sets' })
        ).toBeTruthy();
        expect(toastMock.success).not.toHaveBeenCalled();
    });
});
