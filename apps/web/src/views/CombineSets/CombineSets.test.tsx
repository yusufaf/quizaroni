// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import type { TextbookCredit } from '@quizaroni/shared-types';
import { Studyset } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import {
    bookCredit,
    PHRASEBOOK_CREDIT,
    SPANISH_CREDIT,
} from '../../testing/textbookCredits';
import CombineSets from './CombineSets';

const theme = createTheme();

const SET_A = {
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    title: 'Set A',
    labels: ['a'],
    metadata: {},
    cards: [
        {
            cardUUID: 'card-a',
            term: 'term A',
            definition: 'def A',
            categories: [],
            important: false,
        },
    ],
} as unknown as Studyset;

const SET_B = {
    studysetUUID: '22222222-2222-4222-8222-222222222222',
    title: 'Set B',
    labels: ['b'],
    metadata: {},
    cards: [
        {
            cardUUID: 'card-b',
            term: 'term B',
            definition: 'def B',
            categories: [],
            important: false,
        },
    ],
} as unknown as Studyset;

// A fresh object per render would re-run the page's allSets effect forever.
const ALL = { data: { studysets: [SET_A, SET_B] } };

const credit = (slug: string): TextbookCredit => ({
    provider: 'openstax',
    title: slug,
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    url: `https://openstax.org/books/${slug}/pages/1-introduction`,
});

const navigateSpy = vi.fn();
// Mocked wholesale: the real react-router-dom can't load under React 18 here
// (see ImportCardsModal.test.tsx). AppStyles only uses Link for styling.
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigateSpy,
    useParams: () => ({ id: SET_A.studysetUUID }),
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const toastMock = vi.hoisted(() => ({
    error: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));

const createMock = vi.fn();
vi.mock('state/api/studysetsAPI', () => ({
    useGetAllStudysets: () => ALL,
    useCreateStudyset: () => ({ mutateAsync: createMock }),
}));

const combineButton = () =>
    screen.getByRole('button', {
        name: 'combineSets.combineAndGo',
    }) as HTMLButtonElement;

const combineBothSets = () => {
    render(
        <ThemeProvider theme={theme}>
            <CombineSets />
        </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'combineSets.addSet' }));
    fireEvent.click(combineButton());
};

const expectFailureHandled = async (message = 'combineSets.failed') => {
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(toastMock.error).toHaveBeenCalledWith(
        message,
        expect.objectContaining({ toastId: 'combineSets:failed' })
    );
    expect(navigateSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(combineButton().disabled).toBe(false));
};

describe('CombineSets', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('creates the combined set in one request and opens it', async () => {
        createMock.mockImplementation(async (s?: { studysetUUID: string }) => ({
            studyset: { studysetUUID: s?.studysetUUID },
        }));

        combineBothSets();

        await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
        expect(createMock).toHaveBeenCalledTimes(1);
        const sent = createMock.mock.calls[0]![0];
        expect(sent).toEqual(
            expect.objectContaining({
                studysetUUID: expect.stringMatching(/^[0-9a-f-]{36}$/),
                title: 'combineSets.defaultTitleFromSets',
                cards: expect.arrayContaining([
                    expect.objectContaining({ term: 'term A' }),
                    expect.objectContaining({ term: 'term B' }),
                ]),
                labels: expect.any(Array),
            })
        );
        for (const card of sent.cards) {
            expect(card.studysetUUID).toBe(sent.studysetUUID);
        }
        expect(navigateSpy).toHaveBeenCalledWith(`/view/${sent.studysetUUID}`);
    });

    it('credits every textbook the sets came from, once each', async () => {
        SET_A.credits = [credit('biology-2e')];
        SET_B.credits = [credit('chemistry-2e'), credit('biology-2e')];
        createMock.mockImplementation(async (s: { studysetUUID: string }) => ({
            studyset: { studysetUUID: s.studysetUUID },
        }));

        combineBothSets();

        await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
        expect(createMock.mock.calls[0]![0].credits).toEqual([
            credit('biology-2e'),
            credit('chemistry-2e'),
        ]);
        delete SET_A.credits;
        delete SET_B.credits;
    });

    it('warns while the chosen sets have licenses that conflict', async () => {
        SET_A.credits = [PHRASEBOOK_CREDIT];
        SET_B.credits = [bookCredit('biology-2e')];
        createMock.mockImplementation(async (s: { studysetUUID: string }) => ({
            studyset: { studysetUUID: s.studysetUUID },
        }));
        render(
            <ThemeProvider theme={theme}>
                <CombineSets />
            </ThemeProvider>
        );
        const press = (name: string, index = 0) =>
            fireEvent.click(screen.getAllByRole('button', { name })[index]!);
        const warning = () => screen.queryByText('combineSets.licenseConflict');
        expect(warning()).toBeNull();
        press('combineSets.addSet');
        expect(warning()?.closest('[role="alert"]')).toBeTruthy();
        press('combineSets.removeSet', 1);
        expect(warning()).toBeNull();

        press('combineSets.addSet');
        fireEvent.click(combineButton());
        await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
        delete SET_A.credits;
        delete SET_B.credits;
    });

    it('has no warning for licenses that go together', () => {
        SET_A.credits = [PHRASEBOOK_CREDIT];
        SET_B.credits = [SPANISH_CREDIT];
        render(
            <ThemeProvider theme={theme}>
                <CombineSets />
            </ThemeProvider>
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'combineSets.addSet' })
        );
        expect(combineButton().disabled).toBe(false);
        expect(screen.queryByText('combineSets.licenseConflict')).toBeNull();
        delete SET_A.credits;
        delete SET_B.credits;
    });

    it('is no longer the textbook chapter its first set was', async () => {
        const { metadata } = SET_A;
        SET_A.metadata = {
            terminology: 'Term/Definition',
            textbook: { slug: 'biology-2e', chapter: 4 },
        } as Studyset['metadata'];
        createMock.mockImplementation(async (s: { studysetUUID: string }) => ({
            studyset: { studysetUUID: s.studysetUUID },
        }));

        combineBothSets();

        await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
        expect(createMock.mock.calls[0]![0].metadata).toEqual({
            terminology: 'Term/Definition',
        });
        SET_A.metadata = metadata;
    });

    it.each([
        ['keeps the languages the sets share', 'es', { termLanguage: 'es' }],
        ['drops languages that differ', 'fr', {}],
    ])('%s', async (_name, other, expected) => {
        const [a, b] = [SET_A.metadata, SET_B.metadata];
        SET_A.metadata = { termLanguage: 'es' } as Studyset['metadata'];
        SET_B.metadata = { termLanguage: other } as Studyset['metadata'];
        createMock.mockImplementation(async (s: { studysetUUID: string }) => ({
            studyset: { studysetUUID: s.studysetUUID },
        }));

        combineBothSets();

        await waitFor(() => expect(navigateSpy).toHaveBeenCalled());
        expect(createMock.mock.calls[0]![0].metadata).toEqual(expected);
        [SET_A.metadata, SET_B.metadata] = [a, b];
    });

    it('shows an error and keeps the page usable when the combine fails', async () => {
        createMock.mockRejectedValue(new Error('boom'));
        const consoleSpy = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        combineBothSets();

        await expectFailureHandled();
        consoleSpy.mockRestore();
    });

    it('says when the account has no storage left', async () => {
        createMock.mockRejectedValue(
            new HttpError(413, 'refused', '{"code":"STORAGE_QUOTA"}')
        );
        const consoleSpy = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        combineBothSets();

        await expectFailureHandled('errors.storageFull');
        consoleSpy.mockRestore();
    });

    it('shows a specific size error when the server rejects a large combination', async () => {
        createMock.mockRejectedValue(new HttpError(413, 'too large', '{}'));
        const consoleSpy = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        combineBothSets();

        await expectFailureHandled('combineSets.tooLarge');
        consoleSpy.mockRestore();
    });

    it('treats a response for a different set as a failure', async () => {
        createMock.mockResolvedValue({
            studyset: { studysetUUID: 'server-made-id' },
        });
        const consoleSpy = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        combineBothSets();

        await expectFailureHandled();
        consoleSpy.mockRestore();
    });
});
