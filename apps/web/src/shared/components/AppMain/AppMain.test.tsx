// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { useState } from 'react';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import {
    Link,
    MemoryRouter,
    Route,
    Routes,
    useNavigate,
} from 'react-router-dom';
import AppMain from './AppMain';

let showHeading: (text: string) => void = () => {};

const SlowPage = () => {
    const [title, setTitle] = useState<string | null>(null);
    showHeading = (text) => act(() => setTitle(text));
    return (
        <>
            {title === null ? <p>Loading</p> : <h1>{title || <span />}</h1>}
            <button>Elsewhere</button>
        </>
    );
};

const BackButton = () => {
    const navigate = useNavigate();
    return <button onClick={() => void navigate(-1)}>Back</button>;
};

const renderApp = (initial = '/') =>
    render(
        <MemoryRouter initialEntries={[initial]}>
            <Link to="/second">Second</Link>
            <Link to="/slow">Slow</Link>
            <Link to="/form">Form</Link>
            <Link to="/?q=1">Query</Link>
            <BackButton />
            <AppMain>
                <Routes>
                    <Route path="/" element={<h1>First page</h1>} />
                    <Route path="/second" element={<h1>Second page</h1>} />
                    <Route path="/slow" element={<SlowPage />} />
                    <Route
                        path="/form"
                        element={
                            <>
                                <h1>Form page</h1>
                                <input autoFocus aria-label="Name" />
                            </>
                        }
                    />
                </Routes>
            </AppMain>
        </MemoryRouter>
    );

// A real click also focuses what it lands on; fireEvent's doesn't.
const press = async (el: HTMLElement) => {
    el.focus();
    fireEvent.click(el);
    await act(async () => {});
};
const follow = (name: string) => press(screen.getByRole('link', { name }));
const heading = (name: string) => screen.getByRole('heading', { name });

describe('AppMain', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('leaves focus alone on the first load', () => {
        renderApp();
        expect(document.activeElement).toBe(document.body);
    });

    it("moves focus to the new page's h1 after a link is followed", async () => {
        renderApp();
        await follow('Second');
        expect(document.activeElement).toBe(heading('Second page'));
        expect(screen.getAllByRole('main')).toHaveLength(1);
    });

    it('waits on main until the h1 has text', async () => {
        renderApp();
        await follow('Slow');
        const main = screen.getByRole('main');
        expect(document.activeElement).toBe(main);

        showHeading('');
        await Promise.resolve();
        expect(document.activeElement).toBe(main);

        showHeading('Loaded page');
        await waitFor(() =>
            expect(document.activeElement).toBe(heading('Loaded page'))
        );
    });

    it('stays where the user went while the page was loading', async () => {
        renderApp();
        await follow('Slow');
        const button = screen.getByRole('button', { name: 'Elsewhere' });
        button.focus();
        showHeading('Loaded page');
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(document.activeElement).toBe(button);
    });

    it.each(['pointerDown', 'keyDown', 'wheel', 'touchStart'] as const)(
        'stops waiting for the h1 after a %s',
        async (input) => {
            renderApp();
            await follow('Slow');
            const main = screen.getByRole('main');
            fireEvent[input](main);
            showHeading('Loaded page');
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(document.activeElement).toBe(main);
        }
    );

    it.each([{ key: 'Control' }, { key: 'Enter', repeat: true }])(
        'keeps waiting for the h1 after %o',
        async (init) => {
            renderApp();
            await follow('Slow');
            fireEvent.keyDown(screen.getByRole('main'), init);
            showHeading('Loaded page');
            await waitFor(() =>
                expect(document.activeElement).toBe(heading('Loaded page'))
            );
        }
    );

    it('keeps the h1 focusable while another window is in front', async () => {
        renderApp();
        await follow('Second');
        const h1 = heading('Second page');
        // The browser's window blur: the element stays active.
        fireEvent.blur(h1);
        expect(h1.getAttribute('tabindex')).toBe('-1');

        screen.getByRole('link', { name: 'Slow' }).focus();
        expect(h1.hasAttribute('tabindex')).toBe(false);
    });

    it('leaves focus in a field the new page focused itself', async () => {
        renderApp();
        await follow('Form');
        expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    });

    it('ignores a change of only the query string', async () => {
        renderApp();
        await follow('Query');
        expect(document.activeElement).toBe(
            screen.getByRole('link', { name: 'Query' })
        );
    });

    it('does not scroll to the h1 when going back', async () => {
        renderApp();
        await follow('Second');
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        await press(screen.getByRole('button', { name: 'Back' }));
        expect(document.activeElement).toBe(heading('First page'));
        expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    });

    it('leaves focus in an open dialog', async () => {
        renderApp();
        const dialog = document.createElement('div');
        dialog.className = 'MuiModal-root';
        const input = document.createElement('input');
        dialog.append(input);
        document.body.append(dialog);
        input.focus();
        fireEvent.click(screen.getByRole('link', { name: 'Second' }));
        await act(async () => {});
        expect(heading('Second page')).toBeTruthy();
        expect(document.activeElement).toBe(input);
        dialog.remove();
    });
});
