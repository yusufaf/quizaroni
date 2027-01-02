// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vite-plus/test';
import { render, fireEvent } from '@testing-library/react';
import { ShortcutProvider, useShortcutRegistry } from './ShortcutRegistry';
import { useGlobalKeyListener } from './useGlobalKeyListener';
import type { Shortcut } from './shortcutTypes';
import { useEffect } from 'react';

function Harness({ shortcuts }: { shortcuts: Shortcut[] }) {
    useGlobalKeyListener();
    const reg = useShortcutRegistry();
    useEffect(() => {
        shortcuts.forEach((s) => reg.register(s));
        return () => shortcuts.forEach((s) => reg.unregister(s.id));
    }, []);
    return (
        <>
            <input data-testid="field" />
            <input data-testid="radio" type="radio" />
            <input data-testid="checkbox" type="checkbox" />
            <input data-testid="slider" type="range" />
            <button data-testid="button" />
            <button data-testid="disabled" disabled />
            <a data-testid="link" href="/x">
                x
            </a>
            <div className="MuiModal-root">
                <div data-testid="modal" tabIndex={-1} />
            </div>
        </>
    );
}

const setup = (shortcuts: Shortcut[]) =>
    render(
        <ShortcutProvider>
            <Harness shortcuts={shortcuts} />
        </ShortcutProvider>
    );

describe('useGlobalKeyListener', () => {
    it('fires a matching single-key binding', () => {
        const fn = vi.fn();
        setup([
            {
                id: 'c',
                keys: ['c'],
                scope: 'nav',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
            },
        ]);
        fireEvent.keyDown(document.body, { key: 'c' });
        expect(fn).toHaveBeenCalledOnce();
    });

    it('suppresses non-Escape shortcuts while typing', () => {
        const fn = vi.fn();
        const { getByTestId } = setup([
            {
                id: 'c',
                keys: ['c'],
                scope: 'nav',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
            },
        ]);
        fireEvent.keyDown(getByTestId('field'), { key: 'c' });
        expect(fn).not.toHaveBeenCalled();
    });

    it('allows Escape while typing', () => {
        const fn = vi.fn();
        const { getByTestId } = setup([
            {
                id: 'esc',
                keys: ['Escape'],
                scope: 'global',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
            },
        ]);
        fireEvent.keyDown(getByTestId('field'), { key: 'Escape' });
        expect(fn).toHaveBeenCalledOnce();
    });

    it('ignores shortcuts when a ctrl modifier is held', () => {
        const fn = vi.fn();
        setup([
            {
                id: 'c',
                keys: ['c'],
                scope: 'nav',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
            },
        ]);
        fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true });
        expect(fn).not.toHaveBeenCalled();
    });

    it('skips a binding whose when() is false', () => {
        const fn = vi.fn();
        setup([
            {
                id: 'g',
                keys: ['1'],
                scope: 'study:flashcards',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
                when: () => false,
            },
        ]);
        fireEvent.keyDown(document.body, { key: '1' });
        expect(fn).not.toHaveBeenCalled();
    });

    it('resolves a two-key sequence g h', () => {
        const fn = vi.fn();
        setup([
            {
                id: 'gh',
                keys: ['g h'],
                scope: 'nav',
                descriptionKey: 'shortcuts.actions.help',
                handler: fn,
            },
        ]);
        fireEvent.keyDown(document.body, { key: 'g' });
        fireEvent.keyDown(document.body, { key: 'h' });
        expect(fn).toHaveBeenCalledOnce();
    });

    const binding = (
        keys: string[],
        handler: () => void,
        scope: Shortcut['scope'] = 'study:flashcards'
    ): Shortcut => ({
        id: keys.join(),
        keys,
        scope,
        descriptionKey: 'shortcuts.actions.help',
        handler,
    });

    it.each([
        ['button', 'Enter', 0],
        ['button', ' ', 0],
        ['link', 'Enter', 0],
        ['link', ' ', 1],
        ['disabled', ' ', 1],
        ['button', 'ArrowRight', 1],
    ])('on a focused %s, "%s" fires %i shortcut(s)', (target, key, times) => {
        const fn = vi.fn();
        const { getByTestId } = setup([
            binding([' ', 'Enter', 'ArrowRight'], fn),
        ]);
        const notPrevented = fireEvent.keyDown(getByTestId(target), { key });
        expect(fn).toHaveBeenCalledTimes(times);
        expect(notPrevented).toBe(times === 0);
    });

    it.each([
        ['radio', 'Enter', 1],
        ['radio', '2', 1],
        ['radio', 'ArrowDown', 0],
        ['radio', ' ', 0],
        ['checkbox', 'Enter', 1],
        ['checkbox', 'ArrowDown', 1],
        ['checkbox', ' ', 0],
        ['slider', '2', 1],
        ['slider', 'ArrowDown', 0],
        ['slider', 'Home', 0],
    ])('on a clicked %s, "%s" fires %i shortcut(s)', (target, key, times) => {
        const fn = vi.fn();
        const { getByTestId } = setup([
            binding(['Enter', '2', 'ArrowDown', ' ', 'Home'], fn),
        ]);
        fireEvent.pointerDown(getByTestId(target));
        const notPrevented = fireEvent.keyDown(getByTestId(target), {
            key,
        });
        expect(fn).toHaveBeenCalledTimes(times);
        expect(notPrevented).toBe(times === 0);
    });

    it('gives Space to the page after a click, and back to the button after Tab', () => {
        const fn = vi.fn();
        const { getByTestId } = setup([binding([' '], fn)]);
        const button = getByTestId('button');
        fireEvent.pointerDown(button);
        fireEvent.keyDown(button, { key: ' ' });
        expect(fn).toHaveBeenCalledOnce();
        fireEvent.keyDown(button, { key: 'Tab' });
        fireEvent.keyDown(button, { key: ' ' });
        expect(fn).toHaveBeenCalledOnce();
    });

    it('fires only global shortcuts inside an open dialog or menu', () => {
        const page = vi.fn();
        const global = vi.fn();
        const { getByTestId } = setup([
            binding(['c'], page, 'nav'),
            binding(['?'], global, 'global'),
        ]);
        fireEvent.keyDown(getByTestId('modal'), { key: 'c' });
        fireEvent.keyDown(getByTestId('modal'), { key: '?' });
        expect(page).not.toHaveBeenCalled();
        expect(global).toHaveBeenCalledOnce();
    });
});
