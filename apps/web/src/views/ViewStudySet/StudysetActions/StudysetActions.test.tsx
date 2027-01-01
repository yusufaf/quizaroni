// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vite-plus/test';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { Studyset } from 'shared/types';
import {
    INITIAL_CONFIRM_DIALOG_PROPS,
    STUDYSET_CONFIRM_DIALOGS,
    VIEW_SET_DIALOGS,
} from 'shared/constants';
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
    useNavigate: () => navigate,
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

const navigate = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => ({ value: undefined as boolean | undefined }));

vi.mock('state/api/publishAPI', () => ({
    usePublishEnabled: () => publish.value,
}));

vi.mock('../PublishDialog/PublishDialog', () => ({
    default: ({ open }) => (open ? <div>publish-dialog</div> : null),
}));

const NOT_LOADED = {} as Studyset;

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
                <StudysetActions selectedStudyset={studyset} />
            </QueryClientProvider>
        </ThemeProvider>
    );

const openShare = () =>
    fireEvent.click(screen.getByRole('button', { name: 'actions.share' }));

const more = () => screen.getByRole('button', { name: 'actions.more' });
const openMore = () => fireEvent.click(more());
const items = () =>
    screen.getAllByRole('menuitem').map((item) => item.textContent);
const pick = (name: string) =>
    fireEvent.click(screen.getByRole('menuitem', { name }));

// jsdom doesn't apply container queries.
const hidePrintButton = () => {
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
        (element, pseudo) => {
            const style = real.call(window, element, pseudo);
            if (element.matches('button.wide-only')) style.display = 'none';
            return style;
        }
    );
};

describe('StudysetActions', () => {
    beforeEach(() => {
        cleanup();
        navigate.mockClear();
        useViewSetsStore.setState({ selectedDialog: '' });
        publish.value = true;
    });
    afterEach(() => vi.restoreAllMocks());

    it('edits and prints from buttons of their own', () => {
        render(<style>{'.wide-only { display: inline-flex !important }'}</style>);
        renderActions();
        fireEvent.click(screen.getByRole('button', { name: 'actions.edit' }));
        expect(navigate).toHaveBeenCalledWith(`/edit/${ID}`);
        fireEvent.click(screen.getByRole('button', { name: 'actions.print' }));
        expect(useViewSetsStore.getState().selectedDialog).toBe(
            VIEW_SET_DIALOGS.PRINT
        );
    });

    it('names the menu button and says whether the menu is open', () => {
        renderActions();
        const button = more();
        expect(button.getAttribute('aria-haspopup')).toBe('menu');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        openMore();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(
            document.getElementById(button.getAttribute('aria-controls')!)
        ).toBeTruthy();
    });

    it('puts Print first in the menu only when its button is hidden', () => {
        render(<style>{'.wide-only { display: inline-flex !important }'}</style>);
        renderActions();
        openMore();
        expect(items()).toEqual([
            'actions.download',
            'actions.duplicateStudySet',
            'actions.combineStudySets',
            'actions.manageNotifications',
            'actions.studySetSettings',
            'publish.menuPublish',
            'viewStudySet.resetProgress.menuItem',
            'actions.deleteStudySet',
        ]);
        cleanup();

        hidePrintButton();
        renderActions();
        openMore();
        expect(items()[0]).toBe('actions.print');
        pick('actions.print');
        expect(useViewSetsStore.getState().selectedDialog).toBe(
            VIEW_SET_DIALOGS.PRINT
        );
    });

    it.each([
        ['actions.download', VIEW_SET_DIALOGS.DOWNLOAD],
        ['actions.manageNotifications', VIEW_SET_DIALOGS.NOTIFICATIONS],
        ['actions.studySetSettings', VIEW_SET_DIALOGS.SETTINGS],
    ])('%s opens its dialog', (name, dialog) => {
        renderActions();
        openMore();
        pick(name);
        expect(useViewSetsStore.getState().selectedDialog).toBe(dialog);
    });

    it('combines from the menu', () => {
        renderActions();
        openMore();
        pick('actions.combineStudySets');
        expect(navigate).toHaveBeenCalledWith(`/combine/${ID}`);
    });

    it.each([
        ['actions.duplicateStudySet', STUDYSET_CONFIRM_DIALOGS.DUPLICATE],
        ['actions.deleteStudySet', STUDYSET_CONFIRM_DIALOGS.DELETE],
    ])('%s asks first', (name, type) => {
        const showConfirmDialog = vi.fn();
        const before = useGlobalStore.getState().showConfirmDialog;
        useGlobalStore.setState({ showConfirmDialog });
        renderActions();
        openMore();
        pick(name);
        expect(showConfirmDialog).toHaveBeenCalledWith({
            type,
            studysets: [expect.objectContaining({ studysetUUID: ID })],
        });
        useGlobalStore.setState({ showConfirmDialog: before });
    });

    it('offers to publish only when the server allows it', () => {
        publish.value = false;
        renderActions();
        openMore();
        expect(items()).not.toContain('publish.menuPublish');
        cleanup();

        publish.value = true;
        renderActions();
        openMore();
        pick('publish.menuPublish');
        expect(screen.getByText('publish-dialog')).toBeTruthy();
    });

    it('offers to manage publishing for a published set', () => {
        renderActions(
            makeStudyset({
                metadata: { publiclyViewable: true },
            } as Partial<Studyset>)
        );
        openMore();
        expect(items()).toContain('publish.menuManage');
    });

    it('leaves out what needs the set until it has loaded', () => {
        renderActions(NOT_LOADED);
        openMore();
        expect(items()).not.toContain('actions.duplicateStudySet');
        expect(items()).not.toContain('publish.menuPublish');
        expect(items()).not.toContain('viewStudySet.resetProgress.menuItem');
        expect(items()).not.toContain('actions.deleteStudySet');
        expect(screen.queryByRole('separator')).toBeNull();
    });
});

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
        openMore();
        pick('viewStudySet.resetProgress.menuItem');

        expect(useGlobalStore.getState().confirmDialogProps).toMatchObject({
            open: true,
            type: 'RESET_PROGRESS',
            title: 'viewStudySet.resetProgress.title|Biology',
            props: { studysetUUID: ID },
        });
    });
});
