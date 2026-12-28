// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { Profiler, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { EMPTY_CARD } from 'shared/constants';
import { NotesCardList } from './NotesCard';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
// One of these mounts for every row that opens.
const log = vi.hoisted(() => ({ opened: 0 }));
vi.mock('./NotesList', () => ({
    default: () => {
        useLayoutEffect(() => {
            log.opened += 1;
        }, []);
        return <p data-testid="open-notes" />;
    },
}));

const TOTAL = 200;
const rows = Array.from({ length: TOTAL }, (_, i) => ({
    card: {
        ...EMPTY_CARD,
        cardUUID: `card-${i}`,
        notes: [{ noteUUID: `note-${i}`, text: 'note' }],
    },
    cardNumber: i + 1,
}));
const noop = () => {};

let root: Root;
afterEach(() => {
    root.unmount();
    document.body.replaceChildren();
});

// Rendered without act(), which would run every step at once.
it('opens the notes of many matching cards in small steps', async () => {
    const commits: number[] = [];
    root = createRoot(document.body.appendChild(document.createElement('div')));
    const show = (openNotes: Set<string>) =>
        flushSync(() =>
            root.render(
                <Profiler
                    id="notes"
                    onRender={() => {
                        commits.push(log.opened);
                        log.opened = 0;
                    }}
                >
                    <NotesCardList
                        rows={rows}
                        openNotes={openNotes}
                        editKey=""
                        isCreating={false}
                        studysetUUID="set"
                        sortBy="cardOrder"
                        sortDirection="asc"
                        onToggle={noop}
                        onEditToggle={noop}
                        onEditBlur={noop}
                        onCreate={noop}
                    />
                </Profiler>
            )
        );
    const count = (selector: string) =>
        document.querySelectorAll(selector).length;

    show(new Set());
    await vi.waitFor(() => expect(count('h3')).toBe(TOTAL), 10_000);
    show(new Set(rows.map(({ card }) => card.cardUUID)));
    await vi.waitFor(
        () => expect(count('[data-testid="open-notes"]')).toBe(TOTAL),
        10_000
    );
    expect(Math.max(...commits)).toBeLessThanOrEqual(80);
}, 30_000);
