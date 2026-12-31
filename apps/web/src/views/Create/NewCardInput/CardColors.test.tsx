// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { useState } from 'react';
import NamedColorsDialog from 'components/NamedColorsDialog/NamedColorsDialog';
import { DEFAULT_USER_DATA } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import type { NamedColor } from 'shared/types';
import { useGlobalStore } from 'state/stores/global';
import { useNamedColorUse } from 'state/stores/namedColorUse';
import NewCardHeader from './NewCardHeader';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
const theme = createLightTheme();
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme: theme }) }));

// The account as the server has it. A save replaces the whole list.
const server = vi.hoisted(() => ({
    colors: [] as { name: string; color: string }[],
    saves: 0,
    beforeLoad: undefined as Promise<void> | undefined,
    beforeSave: undefined as Promise<void> | undefined,
}));
vi.mock('state/api/apiClient', () => ({
    BASE_API_URL: '',
    getCommonPostRequestProps: async () => ({}),
    fetchJson: async (url: string, init: { body?: string }) => {
        if (url.endsWith('/update-metadata')) {
            server.saves++;
            await server.beforeSave;
            server.colors = JSON.parse(init.body!).updates.namedColors;
            return { message: 'ok' };
        }
        const { colors } = server;
        await server.beforeLoad;
        return { user: account(colors) };
    },
}));
vi.mock('shared/validation', () => ({
    validate: ({ data }: { data: unknown }) => data,
}));
const account = (namedColors: NamedColor[]) => ({
    ...DEFAULT_USER_DATA,
    userUUID: 'u1',
    metadata: { ...DEFAULT_USER_DATA.metadata, namedColors },
});

const Dialog = () => {
    const { namedColorsDialogProps } = useGlobalStore();
    return namedColorsDialogProps.open ? <NamedColorsDialog /> : null;
};
const Editor = ({ initial }: { initial: string }) => {
    const [backgroundColor, setBackgroundColor] = useState(initial);
    const [shown, setShown] = useState(false);
    const [textShown, setTextShown] = useState(false);
    const unused = vi.fn();
    return (
        <>
            <output>{`${backgroundColor || 'none'} ${shown ? 'shown' : 'hidden'}`}</output>
            <NewCardHeader
                applyBackgroundColor={shown}
                applyTextColor={textShown}
                backgroundColor={backgroundColor}
                textColor=""
                getActionsStack={() => []}
                getCreatedSetCards={() => []}
                getPlace={unused}
                onColorChange={(e: { hex: string }) =>
                    setBackgroundColor(e.hex)
                }
                setActionsStack={unused}
                setApplyBackgroundColor={setShown}
                setApplyTextColor={setTextShown}
                setStateCallback={unused}
                updateCardValue={(_: unknown, __: string, value: string) =>
                    setBackgroundColor(value)
                }
            />
            <Dialog />
        </>
    );
};

const renderEditor = (colors: NamedColor[], initial = '') => {
    server.colors = colors;
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(['user'], { user: account(colors) });
    render(
        <QueryClientProvider client={client}>
            <ThemeProvider theme={theme}>
                <Editor initial={initial} />
            </ThemeProvider>
        </QueryClientProvider>
    );
    return client;
};
const button = (name: string) => screen.getByRole('button', { name });
const openPicker = () =>
    fireEvent.click(button('create.changeBackgroundColor'));
const rows = () => screen.getAllByRole('option', { hidden: true });
const rowNames = () => rows().map((row) => row.textContent);
const marked = () =>
    rows()
        .filter((row) => row.getAttribute('aria-selected') === 'true')
        .map((row) => row.textContent);
const cardText = () => document.querySelector('output')!.textContent;
const nameField = () => screen.getByRole('textbox', { name: 'Color Name' });
const create = (name: string) => {
    fireEvent.change(nameField(), { target: { value: name } });
    fireEvent.keyDown(nameField(), { key: 'Enter' });
};

// Long enough for a save to reach the server.
const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

const RED = { name: 'Red', color: '#ff0000' };
const GREEN = { name: 'Green', color: '#00FF00' };
const ALSO_RED = { name: 'Also red', color: '#ff0000' };

beforeEach(() => {
    server.saves = 0;
    server.beforeLoad = undefined;
    server.beforeSave = undefined;
    useNamedColorUse.setState(useNamedColorUse.getInitialState(), true);
    useGlobalStore.getState().setNamedColorsDialogProps({});
});
afterEach(cleanup);

it('applies a named color, shows it on the card and stays open', () => {
    renderEditor([RED, GREEN]);
    openPicker();
    expect(marked()).toEqual([]);
    fireEvent.click(screen.getByRole('option', { name: 'Red' }));
    expect(cardText()).toBe('#ff0000 shown');
    expect(marked()).toEqual(['Red']);
});

it('sorts by last use the next time it opens, not while it is open', async () => {
    renderEditor([RED, GREEN]);
    openPicker();
    expect(rowNames()).toEqual(['Green', 'Red']);
    fireEvent.click(screen.getByRole('option', { name: 'Red' }));
    expect(rowNames()).toEqual(['Green', 'Red']);

    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    openPicker();
    expect(rowNames()).toEqual(['Red', 'Green']);
});

it('marks only the picked one of two names with the same color', () => {
    renderEditor([RED, ALSO_RED], '#FF0000');
    openPicker();
    expect(marked()).toEqual(['Also red']);
    fireEvent.click(screen.getByRole('option', { name: 'Red' }));
    expect(marked()).toEqual(['Red']);
});

it("shows the card's color when the picker opens", () => {
    renderEditor([RED], '#ff0000');
    expect(cardText()).toBe('#ff0000 hidden');
    openPicker();
    expect(cardText()).toBe('#ff0000 shown');
});

it('has one Tab stop in the list, and Escape returns focus', async () => {
    renderEditor([RED, GREEN]);
    const opener = button('create.changeBackgroundColor');
    opener.focus();
    openPicker();
    expect(
        screen.getByRole('dialog', { name: 'create.changeBackgroundColor' })
    ).toBeTruthy();
    expect(rows().map((row) => row.tabIndex)).toEqual([0, -1]);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
});

it('removes and hides the color', () => {
    renderEditor([RED], '#ff0000');
    openPicker();
    const eye = button('create.namedColors.showColor');
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(eye);
    expect(eye.getAttribute('aria-pressed')).toBe('false');
    expect(cardText()).toBe('#ff0000 hidden');
    fireEvent.click(button('create.namedColors.removeColor'));
    expect(cardText()).toBe('none hidden');
    expect(marked()).toEqual([]);
});

it('leaves out empty colors that were saved before', () => {
    renderEditor([{ name: 'Broken', color: '' }]);
    openPicker();
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByText('create.namedColors.empty')).toBeTruthy();
    // They can still be deleted.
    expect(button('create.namedColors.manageLabel')).toBeTruthy();
});

it('saves the color a card without one shows, and it can be used at once', async () => {
    renderEditor([]);
    openPicker();
    expect(
        screen.queryByRole('button', { name: 'create.namedColors.manageLabel' })
    ).toBeNull();
    fireEvent.click(button('create.namedColors.saveThis'));
    create(' Ink ');
    await waitFor(() =>
        expect(server.colors).toEqual([{ name: 'Ink', color: '#000000' }])
    );
    await waitFor(() => expect(rowNames()).toEqual(['Ink']));
    act(() => useGlobalStore.getState().setNamedColorsDialogProps({}));
    const ink = await screen.findByRole('option', { name: 'Ink' });
    // The button that opened the dialog is gone.
    expect(document.activeElement).toBe(
        screen.getByRole('dialog', { name: 'create.changeBackgroundColor' })
    );
    fireEvent.click(ink);
    expect(cardText()).toBe('#000000 shown');
});

it('puts a new color first, even if the dialog closes before it is saved', async () => {
    useNamedColorUse.getState().recordUse('u1', 'Red');
    renderEditor([RED, GREEN], '#0000ff');
    openPicker();
    expect(rowNames()).toEqual(['Red', 'Green']);
    fireEvent.click(button('create.namedColors.save'));
    create('Blue');
    act(() => useGlobalStore.getState().setNamedColorsDialogProps({}));
    await waitFor(() => expect(rowNames()).toEqual(['Blue', 'Red', 'Green']));
});

it('rejects a name that differs only in spaces', () => {
    renderEditor([RED], '#0000ff');
    openPicker();
    fireEvent.click(button('create.namedColors.save'));
    create('Red ');
    expect(
        screen.getByText('Color with that name already exists')
    ).toBeTruthy();
    expect(server.saves).toBe(0);
});

it("doesn't save again until the saved list has loaded", async () => {
    let load = () => {};
    server.beforeLoad = new Promise((resolve) => (load = resolve));
    renderEditor([RED], '#0000ff');
    openPicker();
    fireEvent.click(button('create.namedColors.save'));
    create('Blue');
    await waitFor(() => expect(server.saves).toBe(1));
    await waitFor(() =>
        expect((nameField() as HTMLInputElement).value).toBe('')
    );
    create('Navy');
    await settle();
    expect(server.saves).toBe(1);

    await act(async () => load());
    await waitFor(() =>
        expect(button('Create Named Color')).toHaveProperty('disabled', false)
    );
    create('Navy');
    await waitFor(() => expect(server.saves).toBe(2));
    expect(server.colors.map(({ name }) => name)).toEqual([
        'Red',
        'Blue',
        'Navy',
    ]);
});

it("doesn't save again from a reopened dialog while the first save runs", async () => {
    let save = () => {};
    server.beforeSave = new Promise((resolve) => (save = resolve));
    renderEditor([RED], '#0000ff');
    openPicker();
    fireEvent.click(button('create.namedColors.save'));
    create('Blue');
    await waitFor(() => expect(server.saves).toBe(1));
    act(() => useGlobalStore.getState().setNamedColorsDialogProps({}));
    fireEvent.click(await screen.findByLabelText('create.namedColors.save'));
    create('Navy');
    await settle();
    expect(server.saves).toBe(1);
    await act(async () => save());
});

it("doesn't save again when an older reload finishes during a save", async () => {
    let save = () => {};
    let loadOld = () => {};
    let load = () => {};
    server.beforeLoad = new Promise((resolve) => (loadOld = resolve));
    server.beforeSave = new Promise((resolve) => (save = resolve));
    const client = renderEditor([RED], '#0000ff');
    openPicker();
    act(() => void client.refetchQueries({ queryKey: ['user'] }));
    fireEvent.click(button('create.namedColors.save'));
    create('Blue');
    await waitFor(() => expect(server.saves).toBe(1));
    await act(async () => loadOld());
    await settle();

    server.beforeLoad = new Promise((resolve) => (load = resolve));
    await act(async () => save());
    await waitFor(() =>
        expect((nameField() as HTMLInputElement).value).toBe('')
    );
    create('Navy');
    await settle();
    expect(server.saves).toBe(1);
    await act(async () => load());
});

it('opens the dialog at the list from Manage', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    renderEditor([RED]);
    openPicker();
    fireEvent.click(button('create.namedColors.manageLabel'));
    expect(document.activeElement).not.toBe(nameField());
    expect(
        within(scrolled.mock.contexts[0] as HTMLElement).getByText('Red')
    ).toBeTruthy();
});
