// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import useGradualKeys from './useGradualKeys';

// Rendered without act(), which would run every step at once.
let root: Root;
let mounted: string[];
let unmounted: string[];
let sizes: number[];
let alive: number;

const Item = ({ name }: { name: string }) => {
    useEffect(() => {
        mounted.push(name);
        alive += 1;
        return () => {
            unmounted.push(name);
            alive -= 1;
        };
    }, [name]);
    return <li>{name}</li>;
};
const List = ({ keys }: { keys: string[] }) => {
    const shown = useGradualKeys(keys);
    sizes.push(shown.size);
    return (
        <ul>
            {keys.map((key) => shown.has(key) && <Item key={key} name={key} />)}
        </ul>
    );
};
const show = (keys: string[]) =>
    flushSync(() => root.render(<List keys={keys} />));
const onPage = () =>
    [...document.querySelectorAll('li')].map((item) => item.textContent);
// Items report themselves in an effect, which can run after they are on the page.
const settled = (keys: string[]) =>
    vi.waitFor(() => {
        expect(onPage()).toEqual(keys);
        expect(alive).toBe(keys.length);
    });

const ALL = Array.from({ length: 1000 }, (_, i) => `item ${i}`);

beforeEach(() => {
    mounted = [];
    unmounted = [];
    sizes = [];
    alive = 0;
    root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
    root.unmount();
    document.body.replaceChildren();
});

it('starts with 40 items and grows to all of them in small steps', async () => {
    show(ALL);
    expect(onPage()).toEqual(ALL.slice(0, 40));
    await settled(ALL);
    sizes
        .slice(1)
        .forEach((size, i) => expect(size - sizes[i]!).toBeLessThanOrEqual(80));
    expect(mounted).toHaveLength(1000);
});

it('shows a short list whole', () => {
    show(ALL.slice(0, 12));
    expect(onPage()).toEqual(ALL.slice(0, 12));
});

it('shows every item before the page is printed', () => {
    show(ALL);
    window.dispatchEvent(new Event('beforeprint'));
    expect(onPage()).toEqual(ALL);
});

it('keeps the items that stay in the list', async () => {
    show(ALL);
    await settled(ALL);
    mounted = [];
    const matches = ALL.filter((_, i) => i % 10 !== 3);
    show(matches);
    expect(onPage()).toEqual(matches);
    expect(mounted).toEqual([]);
    expect(unmounted).toHaveLength(100);

    show(ALL);
    await settled(ALL);
    expect(mounted).toHaveLength(100);
});

it('keeps every item when the order changes', async () => {
    show(ALL);
    await settled(ALL);
    mounted = [];
    const reversed = [...ALL].reverse();
    show(reversed);
    expect(onPage()).toEqual(reversed);
    expect(mounted).toEqual([]);
    expect(unmounted).toEqual([]);
});

it('adds in steps again what comes back after a short list', async () => {
    show(ALL);
    await settled(ALL);
    show(ALL.slice(990));
    show(ALL);
    expect(onPage()).toEqual([...ALL.slice(0, 40), ...ALL.slice(990)]);
    await settled(ALL);
});

it('drops a pending step when the list changes', async () => {
    show(ALL);
    show(ALL.slice(500));
    expect(onPage()).toEqual(ALL.slice(500, 540));
    await settled(ALL.slice(500));
});
