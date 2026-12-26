// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import type { Studyset } from 'shared/types';
import ViewStudySetCard from './ViewStudySetCard';

const muiTheme = createTheme();

const ai = vi.hoisted(() => ({
    enabled: vi.fn<() => boolean | undefined>(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));
vi.mock('state/api/aiAPI', () => ({ useAIChatEnabled: ai.enabled }));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));
const updateStudyset = vi.hoisted(() => vi.fn());
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutate: updateStudyset }),
}));
vi.mock('hooks/useSpeechSynthesis', () => ({
    default: () => ({ cancel: vi.fn(), speak: vi.fn() }),
}));
vi.mock('@dnd-kit/sortable', () => ({
    useSortable: () => ({
        attributes: {},
        listeners: {},
        setNodeRef: () => {},
        transform: null,
        transition: undefined,
        isDragging: false,
    }),
}));
vi.mock('components/ImageGallery/ImageGallery', () => ({
    default: () => null,
}));
vi.mock('./CategoriesPopover', () => ({ default: () => null }));

const studyset = {
    cards: [],
    categories: [],
    createdAt: '2026-10-01T12:00:00.000Z',
    description: '',
    favorited: false,
    labels: [],
    lastViewed: '2026-10-01T12:00:00.000Z',
    metadata: {
        backgroundColorVisible: false,
        cardCountVisible: true,
        contentOnly: false,
        customLabelTerminology: '',
        customTerminology: '',
        labelTerminology: 'Card',
        notesDrawerInitial: 'open',
        notesDrawerPosition: 'right',
        publiclyViewable: false,
        terminology: 'Term/Definition',
        textColorVisible: false,
    },
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    title: 'Owned set',
    username: 'owner',
    userUUID: '33333333-3333-4333-8333-333333333333',
} as unknown as Studyset;

const renderCard = (index = 0, selectedStudyset = studyset) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ThemeProvider theme={muiTheme}>
                <ViewStudySetCard
                    card={{ ...EMPTY_CARD, term: 'T', definition: 'D' }}
                    index={index}
                    selectedStudyset={selectedStudyset}
                />
            </ThemeProvider>
        </QueryClientProvider>
    );

beforeEach(() => {
    vi.stubGlobal('speechSynthesis', {
        cancel: vi.fn(),
        speak: vi.fn(),
        getVoices: () => [],
    });
});

afterEach(() => {
    // Unmount first: the card's cleanup calls speechSynthesis.cancel().
    cleanup();
    vi.unstubAllGlobals();
});

it('saves a star with the copy it was built from (#610)', () => {
    const card = { ...EMPTY_CARD, term: 'T', definition: 'D' };
    const loaded = { ...studyset, cards: [card] };
    renderCard(0, loaded);
    fireEvent.click(
        screen.getByRole('button', {
            name: 'common:viewStudySet.markImportant',
        })
    );
    expect(updateStudyset).toHaveBeenCalledExactlyOnceWith({
        studysetUUID: studyset.studysetUUID,
        updates: { cards: [{ ...card, important: true }] },
        base: loaded,
    });
});

describe('ViewStudySetCard Tab order', () => {
    it('the card itself is not a Tab stop (#400)', () => {
        const { container } = renderCard(2);
        const root = container.querySelector('.MuiCard-root');
        expect(root).toBeTruthy();
        expect(root?.hasAttribute('tabindex')).toBe(false);
    });
});

describe('ViewStudySetCard explain button', () => {
    it('is shown when AI chat is on', () => {
        ai.enabled.mockReturnValue(true);
        renderCard();
        expect(
            screen.getByRole('button', { name: 'aiChat.actions.explainCard' })
        ).toBeTruthy();
    });

    it('is hidden on a set with textbook credits', () => {
        ai.enabled.mockReturnValue(true);
        renderCard(0, { ...studyset, credits: [{}] } as Studyset);
        expect(
            screen.queryByRole('button', { name: 'aiChat.actions.explainCard' })
        ).toBeNull();
    });

    it.each([false, undefined])('is hidden when the status is %s', (value) => {
        ai.enabled.mockReturnValue(value);
        renderCard();
        expect(
            screen.queryByRole('button', { name: 'aiChat.actions.explainCard' })
        ).toBeNull();
        expect(
            screen.getByRole('button', { name: 'common:viewStudySet.playTts' })
        ).toBeTruthy();
    });
});
