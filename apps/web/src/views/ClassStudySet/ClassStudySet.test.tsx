// @vitest-environment jsdom
import 'fake-indexeddb/auto';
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
    within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Studyset } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import { resetDatabase } from 'state/local/db';
import { classSetOverlayRepository } from 'state/local/repositories/ClassSetRepository';
import ClassStudySet from './ClassStudySet';

const SET = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';
const CARD = '55555555-5555-4555-8555-555555555555';

const mocks = vi.hoisted(() => ({
    copy: vi.fn(),
    user: undefined as unknown,
    leaderboard: undefined as unknown,
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));
vi.mock('react-toastify', () => ({ toast: mocks.toast }));
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'student' }, isAuthenticated: true }),
}));
vi.mock('state/api/classesAPI', () => ({
    useClass: () => ({ data: { leaderboard: mocks.leaderboard } }),
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: mocks.user }),
}));
vi.mock('state/api/studysetsAPI', () => ({
    useCopyPublicStudyset: () => ({
        mutateAsync: mocks.copy,
        isPending: false,
    }),
}));
vi.mock('views/ViewStudySet/StudyModesGrid/StudyModesGrid', () => ({
    default: () => <p>study-modes</p>,
}));
vi.mock('components/ImageGallery/ImageGallery', () => ({
    default: () => null,
}));

const studyset = {
    studysetUUID: SET,
    userUUID: 'teacher',
    username: 'mrs-k',
    title: 'Cells',
    description: 'Unit 3',
    cards: [
        {
            cardUUID: CARD,
            term: 'Mitochondria',
            definition: 'Powerhouse',
            categories: [],
            important: false,
            notes: [],
            files: [],
        },
    ],
    categories: [],
    labels: [],
    lastViewed: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
} as unknown as Studyset;

const fetchMock = vi.fn(() => Promise.reject(new Error('no network')));

beforeEach(() => {
    mocks.user = { user: { labels: ['exam'] } };
    mocks.copy.mockReset();
    mocks.toast.success.mockClear();
    mocks.toast.error.mockClear();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
    vi.unstubAllGlobals();
    await resetDatabase();
});

const renderSet = (set = studyset, state?: { classId: string }) =>
    render(
        <MemoryRouter initialEntries={[{ pathname: '/view', state }]}>
            <QueryClientProvider
                client={
                    new QueryClient({
                        defaultOptions: { queries: { retry: false } },
                    })
                }
            >
                <ClassStudySet studyset={set} />
            </QueryClientProvider>
        </MemoryRouter>
    );

const overlay = () => classSetOverlayRepository.get('student', SET);

describe('ClassStudySet leaderboard link', () => {
    const link = () =>
        screen.queryByRole('link', { name: 'classes.leaderboard.tab' });

    afterEach(() => {
        mocks.leaderboard = undefined;
    });

    it('opens the class it came from, on this set', () => {
        mocks.leaderboard = { enabled: true, joined: false };
        renderSet(studyset, { classId: 'c1' });
        expect(link()?.getAttribute('href')).toBe(
            `/classes/c1?tab=leaderboard&set=${SET}`
        );
    });

    it('is missing without a class or with the leaderboard off', () => {
        mocks.leaderboard = { enabled: true, joined: false };
        renderSet();
        expect(link()).toBeNull();
        cleanup();
        mocks.leaderboard = { enabled: false, joined: true };
        renderSet(studyset, { classId: 'c1' });
        expect(link()).toBeNull();
    });
});

describe('ClassStudySet', () => {
    it('credits the textbook its cards came from', () => {
        renderSet({
            ...studyset,
            credits: [
                {
                    provider: 'openstax',
                    title: 'Biology 2e',
                    license: 'CC BY-NC-SA 4.0',
                    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
                    url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
                },
            ],
        });
        expect(screen.getByText('Access for free at')).toBeTruthy();
    });

    it('shows the set read-only, with study modes', () => {
        renderSet();
        expect(
            screen.getByRole('heading', { level: 1, name: 'Cells' })
        ).toBeTruthy();
        expect(screen.getByText('classSet.readOnly')).toBeTruthy();
        expect(screen.getByText('study-modes')).toBeTruthy();
        expect(screen.getByText('Mitochondria')).toBeTruthy();
    });

    it('keeps line breaks and wraps long words in card text (#413)', () => {
        renderSet({
            ...studyset,
            cards: [
                {
                    ...studyset.cards[0]!,
                    term: 't one\nt two\nt three',
                    definition: 'd one\nd two\nd three',
                },
            ],
        });
        for (const text of [/t one t two t three/, /d one d two d three/]) {
            const style = getComputedStyle(screen.getByText(text));
            expect(style.whiteSpace).toBe('pre-wrap');
            expect(style.wordBreak).toBe('break-word');
        }
    });

    it('keeps the favorite, labels and notes on this device only', async () => {
        renderSet();

        const star = screen.getByRole('button', { name: 'classSet.favorite' });
        fireEvent.click(star);
        await waitFor(async () =>
            expect((await overlay()).favorited).toBe(true)
        );
        await waitFor(() =>
            expect(star.getAttribute('aria-pressed')).toBe('true')
        );

        const labels = screen.getByLabelText('classSet.labels');
        fireEvent.change(labels, { target: { value: 'exam' } });
        fireEvent.keyDown(labels, { key: 'Enter' });
        await waitFor(async () =>
            expect((await overlay()).labels).toEqual(['exam'])
        );

        fireEvent.click(screen.getByText('classSet.addNote'));
        const note = await screen.findByLabelText('classSet.noteLabel');
        fireEvent.change(note, { target: { value: 'ATP' } });
        fireEvent.blur(note);
        await waitFor(async () =>
            expect((await overlay()).notes[CARD]?.[0]?.text).toBe('ATP')
        );

        fireEvent.click(
            screen.getByRole('button', { name: 'classSet.deleteNote' })
        );
        await waitFor(async () =>
            expect((await overlay()).notes[CARD]).toEqual([])
        );

        // Nothing went to the server, so the teacher's set is untouched.
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('renders without the user profile, as on an offline reload', () => {
        mocks.user = undefined;
        renderSet();
        expect(screen.getByLabelText('classSet.labels')).toBeTruthy();
    });

    it('warns that progress won’t follow a copy before making one', async () => {
        mocks.copy.mockResolvedValue({});
        renderSet();
        fireEvent.click(screen.getByText('classSet.saveCopy'));

        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('classSet.copyBody')).toBeTruthy();
        expect(mocks.copy).not.toHaveBeenCalled();

        fireEvent.click(within(dialog).getByText('classSet.copyConfirm'));
        await waitFor(() =>
            expect(mocks.copy).toHaveBeenCalledWith({ studysetUUID: SET })
        );
        await waitFor(() =>
            expect(mocks.toast.success).toHaveBeenCalledWith(
                'classSet.copySuccess'
            )
        );
    });

    it('says the set is no longer shared when the copy is refused', async () => {
        mocks.copy.mockRejectedValue(new HttpError(404, 'Not found'));
        renderSet();
        fireEvent.click(screen.getByText('classSet.saveCopy'));
        fireEvent.click(
            within(await screen.findByRole('dialog')).getByText(
                'classSet.copyConfirm'
            )
        );
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledWith(
                'classSet.copyUnavailable'
            )
        );
    });
});
