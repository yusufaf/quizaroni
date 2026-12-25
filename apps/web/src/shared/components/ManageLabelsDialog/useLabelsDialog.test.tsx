// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { renderHook, act } from '@testing-library/react';
import { useGlobalStore } from 'state/stores/global';
import { useLabelsDialog } from './useLabelsDialog';

// Renaming a label that a set uses goes through the cascade preview; the
// confirm step must send the rename the preview was opened for.

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const toastMock = vi.hoisted(() => ({
    warning: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));

const { data, mutations, mutation } = vi.hoisted(() => ({
    data: { profileLabels: [] as string[], setLabels: [] as string[] },
    mutations: {
        create: vi.fn(),
        edit: vi.fn(),
        delete: vi.fn(),
        assign: vi.fn(),
    },
    mutation: (mutate: () => void) => () => ({
        mutate,
        isPending: false,
        isSuccess: false,
        isError: false,
    }),
}));

vi.mock('state/api/studysetsAPI', () => ({
    useCreateLabel: mutation(mutations.create),
    useEditLabel: mutation(mutations.edit),
    useDeleteLabel: mutation(mutations.delete),
    useBatchUpdateStudysetLabels: mutation(mutations.assign),
    useGetAllStudysets: () => ({
        data: {
            studysets: [
                {
                    studysetUUID: 's1',
                    title: 'Bio set',
                    labels: data.setLabels,
                },
            ],
        },
    }),
    useGetStudyset: () => ({ data: undefined }),
}));

vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({
        data: { user: { labels: data.profileLabels, userUUID: 'u' } },
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    data.profileLabels = ['Old', 'Unused'];
    data.setLabels = ['Old'];
    useGlobalStore.getState().setLabelsDialogProps({ open: true });
});

describe('useLabelsDialog assign', () => {
    it('adds to the labels the sets already have', () => {
        const { result } = renderHook(() => useLabelsDialog());

        act(() => {
            result.current.setSelectedStudysetUUIDs(['s1']);
            result.current.setAssignLabels(['Unused']);
        });
        act(() => result.current.handleAssignLabel());

        expect(mutations.assign).toHaveBeenCalledExactlyOnceWith({
            studysetUpdates: [['s1', ['Unused']]],
            mode: 'add',
        });
    });
});

describe('useLabelsDialog label limit', () => {
    const assign = (count: number) => {
        const { result } = renderHook(() => useLabelsDialog());
        act(() => {
            result.current.setSelectedStudysetUUIDs(['s1']);
            result.current.setAssignLabels([
                'Old',
                ...Array.from({ length: count }, (_, i) => `L${i}`),
            ]);
        });
        act(() => result.current.handleAssignLabel());
    };

    it('counts the labels a set already has, once each', () => {
        assign(9);
        expect(toastMock.warning).not.toHaveBeenCalled();
    });

    it('warns when a set ends up with more than 10', () => {
        const { result } = renderHook(() => useLabelsDialog());
        act(() => {
            result.current.setSelectedStudysetUUIDs(['s1']);
            result.current.setAssignLabels(
                Array.from({ length: 10 }, (_, i) => `L${i}`)
            );
        });
        act(() => result.current.handleAssignLabel());
        expect(toastMock.warning).toHaveBeenCalledOnce();
    });
});

describe('useLabelsDialog rename', () => {
    it('renames an in-use label once the preview is confirmed', () => {
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(0, ' New '));

        expect(result.current.showCascadePreview).toBe(true);
        expect(result.current.cascadeAction).toBe('edit');
        expect(mutations.edit).not.toHaveBeenCalled();
        expect(result.current.affectedItems.map((i) => i.name)).toEqual([
            'Bio set',
        ]);

        act(() => result.current.handleConfirmCascade());

        expect(mutations.edit).toHaveBeenCalledExactlyOnceWith({
            index: 0,
            oldLabel: 'Old',
            newLabel: 'New',
        });
    });

    it('renames an unused label straight away', () => {
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(1, 'Other'));

        expect(result.current.showCascadePreview).toBe(false);
        expect(mutations.edit).toHaveBeenCalledExactlyOnceWith({
            index: 1,
            oldLabel: 'Unused',
            newLabel: 'Other',
        });
    });

    it('treats a name that only adds spaces as no change', () => {
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(0, 'Old '));

        expect(result.current.showCascadePreview).toBe(false);
        expect(mutations.edit).not.toHaveBeenCalled();
    });

    it('sends nothing once the preview is closed', () => {
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(0, 'New'));
        act(() => result.current.handleCloseCascadePreview());
        act(() => result.current.handleConfirmCascade());

        expect(mutations.edit).not.toHaveBeenCalled();
    });
});

describe('useLabelsDialog padded labels', () => {
    it('previews a rename for a set carrying a padded copy', () => {
        data.setLabels = ['Old '];
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(0, 'New'));

        expect(result.current.showCascadePreview).toBe(true);
        expect(mutations.edit).not.toHaveBeenCalled();
    });

    it('leaves sets with the clean label out of a padded rename', () => {
        data.profileLabels = ['Old', 'Old '];
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleEdit(1, 'New'));

        expect(result.current.showCascadePreview).toBe(false);
        expect(mutations.edit).toHaveBeenCalledExactlyOnceWith({
            index: 1,
            oldLabel: 'Old ',
            newLabel: 'New',
        });
    });

    it('previews a delete for a set carrying a padded copy', () => {
        data.setLabels = ['Old '];
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleDeleteToggle(0));
        act(() => result.current.handleDelete());

        expect(result.current.showCascadePreview).toBe(true);
        expect(mutations.delete).not.toHaveBeenCalled();
    });

    it('deletes a padded duplicate straight away, as no set loses it', () => {
        data.profileLabels = ['Old', 'Old '];
        const { result } = renderHook(() => useLabelsDialog());

        act(() => result.current.handleDeleteToggle(1));
        act(() => result.current.handleDelete());

        expect(result.current.showCascadePreview).toBe(false);
        expect(mutations.delete).toHaveBeenCalledExactlyOnceWith({
            labelsToDelete: ['Old '],
        });
    });
});
