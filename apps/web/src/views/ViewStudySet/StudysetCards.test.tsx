// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { Profiler, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { EMPTY_CARD } from 'shared/constants';
import type { CardDisplay } from './useCardDisplay';
import StudysetCards from './StudysetCards';

// Rendered without act(), which would run every step at once.
const log = vi.hoisted(() => ({ rendered: [] as boolean[], added: 0 }));
vi.mock('./ViewStudySetCard', () => ({
    default: ({ aiAllowed }: { aiAllowed: boolean }) => {
        log.rendered.push(aiAllowed);
        useLayoutEffect(() => {
            if (aiAllowed) log.added += 1;
        }, [aiAllowed]);
        return <p data-explain={aiAllowed} />;
    },
}));

const TOTAL = 300;
const cards = Array.from({ length: TOTAL }, (_, i) => ({
    ...EMPTY_CARD,
    cardUUID: `card-${i}`,
}));
const positions = new Map(cards.map((card, i) => [card, i]));
const saveCards = vi.fn();

let root: Root;
let commits: number[];
const show = (aiAllowed: boolean) =>
    flushSync(() =>
        root.render(
            <Profiler
                id="cards"
                onRender={() => {
                    commits.push(log.added);
                    log.added = 0;
                }}
            >
                <StudysetCards
                    cards={cards}
                    positions={positions}
                    viewMode="list"
                    view="all"
                    display={{} as CardDisplay}
                    aiAllowed={aiAllowed}
                    saveCards={saveCards}
                />
            </Profiler>
        )
    );
const count = (selector: string) => document.querySelectorAll(selector).length;

beforeEach(() => {
    log.rendered = [];
    log.added = 0;
    commits = [];
    root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
    root.unmount();
    document.body.replaceChildren();
});

it('adds the Explain buttons in small steps when the AI status is late', async () => {
    show(false);
    await vi.waitFor(() => expect(count('p')).toBe(TOTAL));
    commits = [];
    show(true);
    await vi.waitFor(() => expect(count('p[data-explain="true"]')).toBe(TOTAL));
    expect(Math.max(...commits)).toBeLessThanOrEqual(80);
    expect(commits.reduce((sum, added) => sum + added, 0)).toBe(TOTAL);
});

it('mounts each card with its Explain button when the status is known', async () => {
    show(true);
    await vi.waitFor(() => expect(count('p')).toBe(TOTAL));
    expect(log.rendered).not.toContain(false);
});
