// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
    createMemoryRouter,
    Link,
    Route,
    RouterProvider,
    Routes,
    useNavigate,
} from 'react-router-dom';
import UnsavedChangesDialog from 'components/UnsavedChangesDialog/UnsavedChangesDialog';
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const Editor = ({ dirty }: { dirty: boolean }) => {
    const { blocker, allowLeaving, leave } = useUnsavedChangesGuard(dirty);
    const navigate = useNavigate();
    return (
        <>
            editor page
            <Link to="/">home</Link>
            <button
                onClick={() => {
                    allowLeaving();
                    void navigate('/');
                }}
            >
                saved
            </button>
            <button onClick={() => void navigate('/edit/set-1?tab=x')}>
                same page
            </button>
            {blocker.state === 'blocked' && (
                <UnsavedChangesDialog
                    onStay={() => blocker.reset()}
                    onLeave={leave}
                />
            )}
        </>
    );
};

// Like the app: one catch-all data route, with the pages in descendant Routes.
const renderEditor = (dirty: boolean) => {
    const router = createMemoryRouter(
        [
            {
                path: '*',
                element: (
                    <Routes>
                        <Route path="/" element="home page" />
                        <Route
                            path="/edit/:id"
                            element={<Editor dirty={dirty} />}
                        />
                    </Routes>
                ),
            },
        ],
        { initialEntries: ['/', '/edit/set-1'], initialIndex: 1 }
    );
    render(<RouterProvider router={router} />);
    return router;
};

const dialog = () =>
    screen.queryByRole('dialog', { name: /unsavedChanges\.title/ });
const click = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
const unloadAsks = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
};

describe('useUnsavedChangesGuard', () => {
    it('leaves without asking when nothing changed', async () => {
        renderEditor(false);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        expect(await screen.findByText('home page')).toBeTruthy();
        expect(dialog()).toBeNull();
    });

    it('asks before following a link, and Keep editing stays', async () => {
        const router = renderEditor(true);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        expect(await screen.findByRole('dialog')).toBeTruthy();
        expect(dialog()).toBeTruthy();

        click('unsavedChanges.stay');
        expect(dialog()).toBeNull();
        expect(router.state.location.pathname).toBe('/edit/set-1');
        expect(screen.getByText(/editor page/)).toBeTruthy();
    });

    it('Discard changes leaves', async () => {
        renderEditor(true);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        await screen.findByRole('dialog');
        click('unsavedChanges.leave');
        expect(await screen.findByText('home page')).toBeTruthy();
    });

    it('asks before going back', async () => {
        const router = renderEditor(true);
        await act(() => router.navigate(-1));
        expect(await screen.findByRole('dialog')).toBeTruthy();
        expect(router.state.location.pathname).toBe('/edit/set-1');
    });

    it('Escape keeps editing', async () => {
        const router = renderEditor(true);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        const open = await screen.findByRole('dialog');
        fireEvent.keyDown(open, { key: 'Escape' });
        expect(dialog()).toBeNull();
        expect(router.state.location.pathname).toBe('/edit/set-1');
    });

    it('focuses Keep editing when the dialog opens', async () => {
        renderEditor(true);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        await screen.findByRole('dialog');
        expect(document.activeElement).toBe(
            screen.getByRole('button', { name: 'unsavedChanges.stay' })
        );
    });

    it("doesn't ask after allowLeaving", async () => {
        renderEditor(true);
        click('saved');
        expect(await screen.findByText('home page')).toBeTruthy();
        expect(dialog()).toBeNull();
    });

    it("doesn't ask for a new query on the same page", async () => {
        const router = renderEditor(true);
        click('same page');
        await act(async () => undefined);
        expect(dialog()).toBeNull();
        expect(router.state.location.search).toBe('?tab=x');
    });

    it('asks before unloading while there are unsaved changes', () => {
        renderEditor(true);
        expect(unloadAsks()).toBe(true);
    });

    it("doesn't ask before unloading when nothing changed", () => {
        renderEditor(false);
        expect(unloadAsks()).toBe(false);
    });

    // The page being left can stay on screen while the next one loads; a
    // second navigation then must not be held by a dialog that never shows.
    it("doesn't hold the next navigation after Discard changes", async () => {
        const router = createMemoryRouter(
            [
                {
                    path: '*',
                    element: (
                        <>
                            <Editor dirty />
                            <Link to="/other">other</Link>
                        </>
                    ),
                },
            ],
            { initialEntries: ['/edit/set-1'] }
        );
        render(<RouterProvider router={router} />);
        fireEvent.click(screen.getByRole('link', { name: 'home' }));
        await screen.findByRole('dialog');
        click('unsavedChanges.leave');
        await act(async () => undefined);
        expect(router.state.location.pathname).toBe('/');

        fireEvent.click(screen.getByRole('link', { name: 'other' }));
        await act(async () => undefined);
        expect(dialog()).toBeNull();
        expect(router.state.location.pathname).toBe('/other');
    });
});
