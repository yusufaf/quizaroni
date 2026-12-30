// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { Studyset } from 'shared/types';
import { INITIAL_CONFIRM_DIALOG_PROPS } from 'shared/constants';
import { useGlobalStore } from 'state/stores/global';
import { useViewSetsStore } from 'state/stores/viewSets';
import StudysetActions from './StudysetActions';

const theme = createTheme();
const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { title?: string }) =>
            o?.title ? `${k}|${o.title}` : k,
    }),
}));

// Mocked wholesale: the real react-router-dom can't load under React 18 here
// (see ImportCardsModal.test.tsx).
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    useParams: () => ({ id: ID }),
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ muiTheme: createTheme() }),
}));

const publish = vi.hoisted(() => ({ value: undefined as boolean | undefined }));

vi.mock('state/api/publishAPI', () => ({
    usePublishEnabled: () => publish.value,
}));

vi.mock('../PublishDialog/PublishDialog', () => ({
    default: ({ open }) => (open ? <div>publish-dialog</div> : null),
}));

const makeStudyset = (overrides: Partial<Studyset> = {}) =>
    ({
        studysetUUID: ID,
        title: 'Biology',
        metadata: { publiclyViewable: false },
        ...overrides,
    }) as unknown as Studyset;

const renderActions = (studyset = makeStudyset()) =>
    render(
        <ThemeProvider theme={theme}>
            <QueryClientProvider client={new QueryClient()}>
                <StudysetActions
                    updateMetadataField={vi.fn()}
                    selectedStudyset={studyset}
                />
            </QueryClientProvider>
        </ThemeProvider>
    );

const openShare = () =>
    fireEvent.click(screen.getByRole('button', { name: 'actions.share' }));

describe('StudysetActions share dialog', () => {
    beforeEach(() => {
        useViewSetsStore.setState({ selectedDialog: '' });
        publish.value = true;
    });

    it('opens the share dialog from the Share button', () => {
        renderActions();
        openShare();

        expect(screen.getByText('dialogs.share.title')).toBeTruthy();
    });

    it('closes the share dialog from its close button', () => {
        renderActions();
        openShare();

        fireEvent.click(
            within(screen.getByRole('dialog')).getByRole('button', {
                name: 'close',
            })
        );
        expect(useViewSetsStore.getState().selectedDialog).toBe('');
    });

    it('opens the publish dialog from the share hint when publishing is on', () => {
        renderActions();
        openShare();

        fireEvent.click(
            within(screen.getByRole('dialog')).getByRole('button', {
                name: 'publish.menuPublish',
            })
        );
        expect(screen.getByText('publish-dialog')).toBeTruthy();
        expect(useViewSetsStore.getState().selectedDialog).toBe('');
    });

    it('says public links are off, with no publish button, while the server has publishing off', () => {
        publish.value = false;
        renderActions();
        openShare();

        expect(screen.getByText('dialogs.share.publishingOff')).toBeTruthy();
        expect(screen.queryByText('dialogs.share.intro')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'publish.menuPublish' })
        ).toBeNull();
    });

    it('offers no publish button while the publishing status is unknown', () => {
        publish.value = undefined;
        renderActions();
        openShare();

        expect(screen.getByText('dialogs.share.intro')).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: 'publish.menuPublish' })
        ).toBeNull();
    });
});

describe('StudysetActions reset study progress (#430)', () => {
    beforeEach(() => {
        useViewSetsStore.setState({ selectedDialog: '' });
        useGlobalStore.setState({
            confirmDialogProps: { ...INITIAL_CONFIRM_DIALOG_PROPS },
        });
    });

    it('opens the confirm dialog naming the set', () => {
        renderActions();
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.controlMenu' })
        );
        fireEvent.click(screen.getByText('viewStudySet.resetProgress.menuItem'));

        expect(useGlobalStore.getState().confirmDialogProps).toMatchObject({
            open: true,
            type: 'RESET_PROGRESS',
            title: 'viewStudySet.resetProgress.title|Biology',
            props: { studysetUUID: ID },
        });
    });
});
