// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { useCreateSetStore } from 'state/stores/createSet';
import CreateSetHeader from './CreateSetHeader';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
const router = vi.hoisted(() => ({
    navigate: vi.fn(),
    params: {} as { id?: string },
}));
vi.mock('react-router-dom', () => ({
    Link: () => null,
    useNavigate: () => router.navigate,
    useParams: () => router.params,
}));
const user = vi.hoisted(() => ({ labels: [] as string[] }));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({
        data: {
            ...DEFAULT_USER_RESPONSE,
            user: { ...DEFAULT_USER_RESPONSE.user, labels: user.labels },
        },
    }),
}));

const muiTheme = createLightTheme();

const onLabelsChange = vi.fn();

afterEach(() => {
    cleanup();
    user.labels = [];
    router.params = {};
    router.navigate.mockClear();
    onLabelsChange.mockClear();
});

const renderHeader = (showSaveDisabledReason: boolean, labels: string[] = []) =>
    render(
        <ThemeProvider theme={muiTheme}>
            <CreateSetHeader
                advancedSectionProps={{ onBlankInputsSubmit: vi.fn() }}
                description=""
                labels={labels}
                languages={{}}
                onLanguagesChange={vi.fn()}
                mainButtonDisabled={showSaveDisabledReason}
                onDescriptionChange={vi.fn()}
                onLabelsChange={onLabelsChange}
                onTitleChange={vi.fn()}
                saveChanges={vi.fn()}
                showSaveDisabledReason={showSaveDisabledReason}
                title=""
            />
        </ThemeProvider>
    );

it('offers a way home when creating a new set', () => {
    renderHeader(false);
    screen.getByRole('heading', { name: 'nav.createStudySet' });
    fireEvent.click(screen.getByRole('button', { name: 'create.backToHome' }));
    expect(router.navigate).toHaveBeenCalledWith('/');
});

it('returns to the current set when editing it', () => {
    router.params = { id: 'set-123' };
    renderHeader(false);
    screen.getByRole('heading', { name: 'create.editYourStudySet' });
    fireEvent.click(
        screen.getByRole('button', { name: 'create.backToViewing' })
    );
    expect(router.navigate).toHaveBeenCalledWith('/view/set-123');
});

it('names every input (#406)', () => {
    useCreateSetStore.getState().setAdvancedSectionProps({
        blankCardsCount: 0,
        expanded: true,
    });
    renderHeader(true);
    const title = screen.getByRole('textbox', { name: 'create.title' });
    expect((title as HTMLInputElement).required).toBe(true);
    screen.getByRole('textbox', { name: 'create.description' });
    screen.getByRole('combobox', { name: 'create.labels' });
    screen.getByRole('spinbutton', { name: 'create.addBlankCards' });
});

it('describes the title and Save with the reason Save is disabled', () => {
    renderHeader(true);
    const { id } = screen.getByText('create.saveDisabledReason');
    for (const element of [
        screen.getByRole('textbox', { name: 'create.title' }),
        screen.getByRole('button', { name: 'create.saveChanges' }),
    ]) {
        expect(element.getAttribute('aria-describedby')).toBe(id);
    }
});

it('gives no reason when there is none', () => {
    renderHeader(false);
    expect(screen.queryByText('create.saveDisabledReason')).toBeNull();
    const title = screen.getByRole('textbox', { name: 'create.title' });
    expect(title.getAttribute('aria-describedby')).toBeNull();
});

it('trims typed labels and drops blank and repeated ones', () => {
    renderHeader(false, ['Bio']);
    const input = screen.getByRole('combobox', { name: 'create.labels' });
    for (const [typed, saved] of [
        [' Chem ', ['Bio', 'Chem']],
        ['Bio ', ['Bio']],
        [' ', ['Bio']],
    ] as const) {
        fireEvent.change(input, { target: { value: typed } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onLabelsChange).toHaveBeenLastCalledWith(saved);
    }
});

it('shows a padded saved label as selected once it is picked', () => {
    user.labels = ['Bio ', 'Bio'];
    renderHeader(false, ['Bio']);
    const input = screen.getByRole('combobox', { name: 'create.labels' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Bio']);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
});
