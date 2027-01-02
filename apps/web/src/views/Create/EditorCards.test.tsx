// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { ThemeProvider } from '@mui/material/styles';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { type ComponentProps, forwardRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import type { Card } from 'shared/types';
import EditorCards from './EditorCards';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { number?: number }) =>
            o?.number === undefined ? k : `${k}:${o.number}`,
    }),
}));
vi.mock('react-router-dom', () => ({
    Link: () => null,
    useParams: () => ({ id: 'set-1' }),
}));
vi.mock('hooks/useFileUpload', () => ({
    default: () => ({ uploadFile: vi.fn() }),
}));
const images = vi.hoisted(() => ({ enabled: false }));
vi.mock('state/api/imagesAPI', () => ({
    useImageSearchEnabled: () => images.enabled,
}));
const theme = createLightTheme();
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme: theme }) }));

const fieldRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('./NewCardInput/GrowingTextarea', () => ({
    default: forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(
        (props, ref) => {
            fieldRenders.count++;
            return <textarea {...props} ref={ref} />;
        }
    ),
}));

const makeCards = (...ids: string[]): Card[] =>
    ids.map((id) => ({ ...EMPTY_CARD, cardUUID: id, term: `term ${id}` }));

const shared = {
    confirmsDeletes: () => true,
    duplicateHints: new Map(),
    getActionsStack: () => [],
    getCreatedSetCards: () => [],
    onColorChange: vi.fn(),
    onDragEnd: vi.fn(),
    onFileAttached: vi.fn(),
    onUploadStart: vi.fn(() => vi.fn()),
    setActionsStack: vi.fn(),
    setCreatedSetCards: vi.fn(),
    updateCardValue: vi.fn(),
};
const list = (cards: Card[]) => (
    <ThemeProvider theme={theme}>
        <EditorCards {...shared} cards={cards} />
    </ThemeProvider>
);

const handles = () =>
    screen.getAllByRole('button', { name: 'create.dragToReorder' });
const fields = () =>
    // In CSS: a query by role or text takes seconds on a large set.
    [
        ...document.querySelectorAll<HTMLTextAreaElement>(
            'textarea[placeholder="create.enterTerm"]'
        ),
    ];
const terms = () => fields().map((field) => field.value);
const numbers = () =>
    [...document.querySelectorAll('h3')].map((h) => h.textContent);
const numbered = (n: number) =>
    Array.from({ length: n }, (_, i) => `create.cardNumber:${i + 1}`);
// dnd-kit measures and listens in timers.
const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

beforeEach(() => {
    images.enabled = false;
});
afterEach(cleanup);

it('picks a card up and puts it down without rendering any card', async () => {
    render(list(makeCards('a', 'b', 'c')));
    await settle();
    const handle = handles()[1]!;
    const instructions = handle.getAttribute('aria-describedby')!;
    expect(document.getElementById(instructions)?.textContent).toContain(
        'space bar'
    );
    expect(handle.getAttribute('aria-roledescription')).toBe('sortable');
    fieldRenders.count = 0;

    handle.focus();
    fireEvent.keyDown(handle, { code: 'Space' });
    await settle();
    expect(handle.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelectorAll('[data-dragging]')).toHaveLength(1);
    expect(document.querySelector('[data-dragging]')!.contains(handle)).toBe(
        true
    );
    expect(
        document.querySelector('[id^="DndLiveRegion"]')?.textContent
    ).toContain('b');

    fireEvent.keyDown(handle, { code: 'Space' });
    await settle();
    expect(handle.hasAttribute('aria-pressed')).toBe(false);
    expect(document.querySelector('[data-dragging]')).toBeNull();
    expect(shared.onDragEnd).toHaveBeenCalledTimes(1);
    expect(fieldRenders.count).toBe(0);
});

// dnd-kit measures the dragged card again when anything around it is added or
// removed, and after a scroll it then draws it in the wrong place.
it("opens a handle's tooltip outside everything around the cards", async () => {
    render(list(makeCards('a', 'b')));
    fireEvent.mouseOver(handles()[0]!);
    const popper = (await screen.findByRole('tooltip')).closest(
        '.MuiTooltip-popper'
    )!;
    expect(popper.parentElement!.contains(handles()[0]!)).toBe(false);
});

it('moves cards without replacing them', () => {
    const [a, b, c] = makeCards('a', 'b', 'c') as [Card, Card, Card];
    const { rerender } = render(list([a, b, c]));
    const before = fields();
    rerender(list([c, a, b]));
    expect(terms()).toEqual(['term c', 'term a', 'term b']);
    expect(numbers()).toEqual(numbered(3));
    expect(fields()).toEqual([before[2], before[0], before[1]]);
});

it('numbers a new card correctly before the others catch up', async () => {
    const cards = makeCards('a', 'b');
    // Without act, which would also run the deferred render.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
        flushSync(() => root.render(list(cards)));
        flushSync(() => root.render(list([...makeCards('new'), ...cards])));
        expect(terms()[0]).toBe('term new');
        expect(numbers()[0]).toBe('create.cardNumber:1');
        await vi.waitFor(() => expect(numbers()).toEqual(numbered(3)));
    } finally {
        root.unmount();
        container.remove();
        vi.unstubAllGlobals();
    }
});

const manyCards = (n: number) =>
    makeCards(...Array.from({ length: n }, (_, i) => `${i + 1}`));

it('ends with every card of a large set, in order and numbered', async () => {
    const cards = manyCards(150);
    render(list(cards));
    await vi.waitFor(() => expect(fields()).toHaveLength(150));
    expect(terms()).toEqual(cards.map(({ term }) => term));
    expect(numbers()).toEqual(numbered(150));
}, 30_000);

it('adds the image menus in small steps when the status is late', async () => {
    const TOTAL = 130;
    const cards = manyCards(TOTAL);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    // With search off, an image button has no menu. Audio needs a recorder,
    // which jsdom lacks, so it never has one.
    const menus = () =>
        container.querySelectorAll('[aria-haspopup="menu"]').length;
    const added: number[] = [];
    const observer = new MutationObserver((records) => {
        added.push(records.length);
    });
    try {
        root.render(list(cards));
        await vi.waitFor(() => expect(fields()).toHaveLength(TOTAL), 20_000);
        expect(menus()).toBe(0);
        observer.observe(container, {
            subtree: true,
            attributeFilter: ['aria-haspopup'],
        });
        images.enabled = true;
        // New cards array: the list is memoized.
        flushSync(() => root.render(list([...cards])));
        await vi.waitFor(() => expect(menus()).toBe(TOTAL * 2), 20_000);
        // Two per card.
        expect(Math.max(...added)).toBeLessThanOrEqual(160);
        expect(added.reduce((sum, n) => sum + n, 0)).toBe(TOTAL * 2);
    } finally {
        observer.disconnect();
        root.unmount();
        container.remove();
        vi.unstubAllGlobals();
    }
}, 45_000);

it('shows many changed cards at once later, and is inert until then', async () => {
    const cards = manyCards(100);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const isInert = () => !!container.querySelector('[inert][aria-busy]');
    const show = (next: Card[]) => flushSync(() => root.render(list(next)));
    const change = (card: Card) => ({ ...card, term: `new ${card.cardUUID}` });
    try {
        show(cards);
        await vi.waitFor(() => expect(fields()).toHaveLength(100), 20_000);

        // One edited card, and the same cards in a new order, show at once.
        const typed = [change(cards[0]!), ...cards.slice(1)];
        show(typed);
        expect(isInert()).toBe(false);
        expect(terms()[0]).toBe('new 1');
        const reversed = [...typed].reverse();
        show(reversed);
        expect(isInert()).toBe(false);
        expect(terms().at(-1)).toBe('new 1');
        await vi.waitFor(
            () => expect(numbers()).toEqual(numbered(100)),
            20_000
        );

        show(reversed.map(change));
        expect(isInert()).toBe(true);
        expect(terms()[0]).toBe('term 100');
        await vi.waitFor(() => expect(isInert()).toBe(false), 20_000);
        expect(terms()[0]).toBe('new 100');
    } finally {
        root.unmount();
        container.remove();
        vi.unstubAllGlobals();
    }
}, 70_000);
