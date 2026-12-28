// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import useGradualCount from './useGradualCount';

// Rendered without act(), which would run every step at once.
let root: Root;
let counts: { view: string; count: number }[];

const List = ({ total, view }: { total: number; view: string }) => {
    const count = Math.min(useGradualCount(total, view), total);
    counts.push({ view, count });
    return <ul data-count={count} />;
};
const show = (total: number, view: string) =>
    flushSync(() => root.render(<List total={total} view={view} />));
const shown = () =>
    Number(document.querySelector('ul')!.getAttribute('data-count'));

beforeEach(() => {
    counts = [];
    const container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
});

afterEach(() => {
    root.unmount();
    document.body.replaceChildren();
});

it('starts with 40 items and grows to all of them in small steps', async () => {
    show(1000, 'all');
    expect(shown()).toBe(40);
    await vi.waitFor(() => expect(shown()).toBe(1000));
    const steps = [...new Set(counts.map(({ count }) => count))];
    steps
        .slice(1)
        .forEach((count, i) =>
            expect(count - steps[i]!).toBeLessThanOrEqual(80)
        );
});

it('shows a short list whole', () => {
    show(12, 'all');
    expect(shown()).toBe(12);
});

it('shows every item before the page is printed', () => {
    show(1000, 'all');
    window.dispatchEvent(new Event('beforeprint'));
    expect(shown()).toBe(1000);
});

it('starts over for a new view', async () => {
    show(1000, 'all');
    await vi.waitFor(() => expect(shown()).toBe(1000));
    show(900, 'search');
    expect(shown()).toBe(40);
    await vi.waitFor(() => expect(shown()).toBe(900));
});

it('starts over when you come back from a view with few items', async () => {
    show(1000, 'all');
    await vi.waitFor(() => expect(shown()).toBe(1000));
    show(10, 'search');
    await new Promise((resolve) => setTimeout(resolve, 20));
    show(1000, 'all');
    expect(shown()).toBe(40);
});

it("doesn't carry a pending step into a new view", async () => {
    show(1000, 'all');
    show(1000, 'search');
    expect(shown()).toBe(40);
    await vi.waitFor(() => expect(shown()).toBe(1000));
    expect(
        counts.filter(({ view }) => view === 'search').map((c) => c.count)[0]
    ).toBe(40);
});

it('keeps what it shows when the list gets longer or shorter', async () => {
    show(1000, 'all');
    await vi.waitFor(() => expect(shown()).toBe(1000));
    show(999, 'all');
    expect(shown()).toBe(999);
    show(1000, 'all');
    expect(shown()).toBe(1000);
});
