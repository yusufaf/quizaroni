// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { toast } from 'react-toastify';
import {
    INITIAL_CONFIRM_DIALOG_PROPS,
    STUDYSET_CONFIRM_DIALOGS,
} from 'shared/constants';
import { cardProgressRepository } from 'state/local/repositories';
import { useGlobalStore } from 'state/stores/global';
import {
    useStudySessionStore,
    whenProgressSaved,
} from 'state/stores/studySession';
import { HttpError } from 'state/api/apiClient';
import GlobalConfirmDialog from './GlobalConfirmDialog';

const ID = '11111111-1111-4111-8111-111111111111';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k),
    }),
}));

// Mocked wholesale: the real react-router-dom can't load under React 18 here
// (see ImportCardsModal.test.tsx).
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/' }),
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

const failures = vi.hoisted(() => ({
    single: null as unknown,
    batch: null as unknown,
    duplicate: null as unknown,
    batchDuplicate: null as unknown,
}));
vi.mock('state/api/studysetsAPI', async (importOriginal) => {
    const mutation = (error: unknown = null) => ({
        mutate: vi.fn(),
        isPending: false,
        isSuccess: false,
        isError: error !== null,
        error,
    });
    return {
        ...(await importOriginal<typeof import('state/api/studysetsAPI')>()),
        useDeleteStudyset: () => mutation(failures.single),
        useDuplicateStudyset: () => mutation(failures.duplicate),
        useBatchDeleteStudysets: () => mutation(failures.batch),
        useBatchDuplicateStudysets: () => mutation(failures.batchDuplicate),
    };
});

vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { deleteForStudyset: vi.fn() },
}));

vi.mock('state/stores/studySession', () => {
    const resetSession = vi.fn();
    const state = { activeSession: null as unknown, resetSession };
    return {
        whenProgressSaved: vi.fn(() => Promise.resolve()),
        useStudySessionStore: Object.assign(() => state, {
            getState: () => state,
        }),
    };
});

const repo = vi.mocked(cardProgressRepository);
const saved = vi.mocked(whenProgressSaved);
const session = useStudySessionStore.getState() as unknown as {
    activeSession: { studysetUUID: string } | null;
    resetSession: ReturnType<typeof vi.fn>;
};

const openResetDialog = () =>
    useGlobalStore.setState({
        confirmDialogProps: {
            open: true,
            type: STUDYSET_CONFIRM_DIALOGS.RESET_PROGRESS,
            title: 'Reset study progress for "Biology"?',
            dialogMessage: 'viewStudySet.resetProgress.message',
            confirmButtonText: 'viewStudySet.resetProgress.confirm',
            props: { studysetUUID: ID },
        },
    });

const renderDialog = () =>
    render(
        <ThemeProvider theme={createTheme()}>
            <GlobalConfirmDialog />
        </ThemeProvider>
    );

const description = () =>
    document.getElementById(
        screen.getByRole('dialog').getAttribute('aria-describedby')!
    )?.textContent;

const confirm = () =>
    fireEvent.click(
        screen.getByRole('button', {
            name: 'viewStudySet.resetProgress.confirm',
        })
    );

describe('GlobalConfirmDialog reset study progress (#430)', () => {
    beforeEach(() => {
        repo.deleteForStudyset.mockResolvedValue(2);
        saved.mockImplementation(() => Promise.resolve());
        openResetDialog();
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        session.activeSession = null;
        useGlobalStore.setState({
            confirmDialogProps: { ...INITIAL_CONFIRM_DIALOG_PROPS },
        });
    });

    it('describes a multiple delete with the names of the sets', () => {
        useGlobalStore.setState({
            confirmDialogProps: {
                open: true,
                type: STUDYSET_CONFIRM_DIALOGS.DELETE_MULTIPLE,
                title: 'Delete',
                dialogMessage: 'These sets will be deleted:',
                props: { studysetUUIDs: [ID], messages: ['Biology'] },
            },
        });
        renderDialog();
        expect(description()).toBe('These sets will be deleted:Biology');
    });

    it("shows the set's title and resets its progress on confirm", async () => {
        renderDialog();
        expect(screen.getByText('Reset study progress for "Biology"?')).toBeTruthy();
        expect(description()).toBe('viewStudySet.resetProgress.message');

        confirm();

        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'viewStudySet.resetProgress.success',
                expect.anything()
            )
        );
        expect(repo.deleteForStudyset).toHaveBeenCalledWith(ID);
        expect(useGlobalStore.getState().confirmDialogProps.open).toBe(false);
    });

    it('waits for pending grades before deleting', async () => {
        let finish!: () => void;
        saved.mockReturnValue(
            new Promise<void>((resolve) => {
                finish = resolve;
            })
        );
        renderDialog();
        confirm();

        await Promise.resolve();
        expect(repo.deleteForStudyset).not.toHaveBeenCalled();

        finish();
        await waitFor(() =>
            expect(repo.deleteForStudyset).toHaveBeenCalledWith(ID)
        );
    });

    it('reports a failed reset', async () => {
        repo.deleteForStudyset.mockRejectedValue(new Error('blocked'));
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            renderDialog();
            confirm();

            await waitFor(() =>
                expect(toast.error).toHaveBeenCalledWith(
                    'viewStudySet.resetProgress.error',
                    expect.anything()
                )
            );
            expect(toast.success).not.toHaveBeenCalled();
        } finally {
            logged.mockRestore();
        }
    });

    it("ends an unfinished study session for the set, but not another set's", async () => {
        session.activeSession = { studysetUUID: ID };
        renderDialog();
        confirm();
        await waitFor(() => expect(session.resetSession).toHaveBeenCalled());

        cleanup();
        session.resetSession.mockClear();
        session.activeSession = { studysetUUID: 'other-set' };
        openResetDialog();
        renderDialog();
        confirm();
        await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
        expect(session.resetSession).not.toHaveBeenCalled();
    });

    it('does nothing on cancel', async () => {
        renderDialog();
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));

        await Promise.resolve();
        expect(saved).not.toHaveBeenCalled();
        expect(repo.deleteForStudyset).not.toHaveBeenCalled();
        expect(useGlobalStore.getState().confirmDialogProps.open).toBe(false);
    });
});

// #619: the server refuses to delete a set while a class has it assigned.
describe('GlobalConfirmDialog refused deletes', () => {
    const assigned = (...titles: string[]) =>
        new HttpError(
            409,
            '',
            JSON.stringify({
                message: 'Study set is assigned in a class',
                code: 'STUDYSET_ASSIGNED',
                studysets: titles.map((title) => ({
                    studysetUUID: ID,
                    title,
                    classes: [
                        { id: 'k0', name: 'Anatomy' },
                        { id: 'k1', name: 'Biology' },
                    ],
                })),
            })
        );

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        failures.single = null;
        failures.batch = null;
    });

    it('names the set and its classes', () => {
        failures.single = assigned('Cells');
        renderDialog();
        expect(toast.error).toHaveBeenCalledTimes(1);
        expect(toast.error).toHaveBeenCalledWith(
            'classes.deleteBlocked.single {"title":"Cells","classes":"Anatomy, Biology"}',
            expect.anything()
        );
    });

    it('names the assigned sets of a bulk delete', () => {
        failures.batch = assigned('Cells', 'Bones');
        renderDialog();
        expect(toast.error).toHaveBeenCalledTimes(1);
        expect(toast.error).toHaveBeenCalledWith(
            'classes.deleteBlocked.multiple {"titles":"Cells (Anatomy, Biology), Bones (Anatomy, Biology)"}',
            expect.anything()
        );
    });

    it('keeps the general message for any other failure', () => {
        failures.single = new HttpError(500, '', '{}');
        failures.batch = new HttpError(409, '', '{}');
        renderDialog();
        expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
            'dialogs.deleteSet.error',
            'dialogs.deleteMultiple.error',
        ]);
    });
});

describe('GlobalConfirmDialog refused duplicates', () => {
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        failures.duplicate = null;
        failures.batchDuplicate = null;
    });
    const shown = () =>
        vi.mocked(toast.error).mock.calls.map(([text]) => text);

    it('says which account limit was reached', () => {
        failures.duplicate = new HttpError(413, '', '{"code":"STORAGE_QUOTA"}');
        failures.batchDuplicate = new HttpError(413, '', '{"code":"SET_LIMIT"}');
        renderDialog();
        expect(shown()).toEqual(['errors.storageFull', 'errors.tooManySets']);
    });

    it('keeps the general message for any other failure', () => {
        failures.duplicate = new HttpError(500, '', '{}');
        failures.batchDuplicate = new HttpError(413, '', '{}');
        renderDialog();
        expect(shown()).toEqual([
            'dialogs.duplicateSet.error',
            'dialogs.duplicateMultiple.error',
        ]);
    });
});
