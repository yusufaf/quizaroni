import { useState, useCallback, useMemo, useEffect } from 'react';
import { useGlobalStore } from 'state/stores/global';
import { useGetUser } from 'state/api/usersAPI';
import {
    useDeleteLabel,
    useEditLabel,
    useBatchUpdateStudysetLabels,
    useGetAllStudysets,
    useGetStudyset,
    useCreateLabel,
} from 'state/api/studysetsAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { ErrorInfo, AffectedItem } from 'shared/components/MetadataDialogs';
import useCustomMutation from 'hooks/useCustomMutation';
import { Studyset } from 'shared/types';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

export const useLabelsDialog = () => {
    const { t } = useTranslation();
    const { labelsDialogProps, setLabelsDialogProps } = useGlobalStore();
    const { studysetUUID = '' } = labelsDialogProps || {};

    const { data = DEFAULT_USER_RESPONSE } = useGetUser({
        enabled: labelsDialogProps.open,
    });
    const { labels = [], userUUID = '' } =
        data?.user ?? DEFAULT_USER_RESPONSE.user;

    const { data: studysetsResponse } = useGetAllStudysets({
        enabled: labelsDialogProps.open,
    });
    const studysets = studysetsResponse?.studysets ?? [];

    const { data: studysetResponse } = useGetStudyset(
        { studysetUUID: labelsDialogProps.studysetUUID ?? '' },
        {
            enabled:
                labelsDialogProps.open &&
                Boolean(labelsDialogProps.studysetUUID),
        }
    );
    const selectedStudyset = studysetResponse?.studyset ?? ({} as Studyset);

    const [selectedTab, setSelectedTab] = useState('MANAGE');
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [deleteIndices, setDeleteIndices] = useState<number[]>([]);
    const [showCascadePreview, setShowCascadePreview] = useState(false);
    const [cascadeAction, setCascadeAction] = useState<
        'edit' | 'delete' | null
    >(null);
    const [selectedStudysetUUIDs, setSelectedStudysetUUIDs] = useState<
        string[]
    >([]);
    const [assignLabels, setAssignLabels] = useState<string[]>([]);
    // The rename the cascade preview was opened for, so confirming sends
    // exactly that even if the label list refetches meanwhile.
    const [pendingEdit, setPendingEdit] = useState<{
        index: number;
        oldLabel: string;
        newLabel: string;
    } | null>(null);

    const { mutate: createLabel, isLoading: isCreatingLabel } =
        useCustomMutation({
            mutation: useCreateLabel,
            successMessage: t('manageLabels.createSuccess'),
            errorMessage: t('manageLabels.createError'),
            onSuccess: () => {
                // Reset will be handled in the tab component
            },
        });

    const { mutate: editLabel, isLoading: isEditingLabel } = useCustomMutation({
        mutation: useEditLabel,
        successMessage: t('manageLabels.editSuccess'),
        errorMessage: t('manageLabels.editError'),
        onSuccess: () => {
            setEditIndex(null);
            setPendingEdit(null);
            setShowCascadePreview(false);
        },
    });

    const { mutate: deleteLabel, isLoading: isDeletingLabel } =
        useCustomMutation({
            mutation: useDeleteLabel,
            successMessage: t('manageLabels.deleteSuccess'),
            errorMessage: t('manageLabels.deleteError'),
            onSuccess: () => {
                setDeleteIndices([]);
                setShowCascadePreview(false);
            },
        });

    const { mutate: batchUpdateLabels, isLoading: isAssigningLabels } =
        useCustomMutation({
            mutation: useBatchUpdateStudysetLabels,
            successMessage: t('manageLabels.assignSuccess'),
            errorMessage: t('manageLabels.assignError'),
        });

    useEffect(() => {
        if (labelsDialogProps.open) {
            if (labelsDialogProps.selectedStudysetUUIDs) {
                setSelectedStudysetUUIDs([
                    ...labelsDialogProps.selectedStudysetUUIDs,
                ]);
            } else if (labelsDialogProps.studysetUUID) {
                // Auto-select current studyset if opened from ViewStudySet
                setSelectedStudysetUUIDs([labelsDialogProps.studysetUUID]);
            }
            if (labelsDialogProps.tab) {
                setSelectedTab(labelsDialogProps.tab);
            }
        }
    }, [labelsDialogProps]);

    const validateName = useCallback(
        (value: string, excludeIndex?: number): ErrorInfo => {
            if (!value.trim()) {
                return { helperText: 'Name cannot be empty' };
            }
            const isDuplicate = labels.some(
                (label, i) => label === value && i !== excludeIndex
            );
            if (isDuplicate) {
                return { helperText: 'Label already exists' };
            }
            return null;
        },
        [labels]
    );

    const getAffectedStudysetsForLabel = useCallback(
        (labelName: string): AffectedItem[] => {
            // Match like the server: a set carrying "Bio " changes along with
            // "Bio", but renaming the padded one of both leaves "Bio" alone.
            const name = labelName.trim();
            const exact = labelName !== name && labels.includes(name);
            return studysets
                .filter((ss) =>
                    ss.labels?.some((l) =>
                        exact ? l === labelName : l.trim() === name
                    )
                )
                .map((ss) => ({
                    name: ss.title,
                    detail: `Labels: ${ss.labels?.join(', ') || 'None'}`,
                }));
        },
        [labels, studysets]
    );

    const getAffectedStudysetsForDelete = useCallback((): AffectedItem[] => {
        const labelsToDelete = deleteIndices.flatMap((i) => labels[i] ?? []);
        // Deleting only a padded copy merges it into the clean label, so no
        // set loses that name.
        const names = labelsToDelete
            .map((l) => l.trim())
            .filter((n) => labelsToDelete.includes(n) || !labels.includes(n));
        return studysets
            .filter((ss) => ss.labels?.some((l) => names.includes(l.trim())))
            .map((ss) => ({
                name: ss.title,
                detail: `Labels: ${ss.labels?.join(', ') || 'None'}`,
            }));
    }, [deleteIndices, labels, studysets]);

    const handleEdit = useCallback(
        (index: number, newName: string) => {
            const oldLabel = labels[index];
            if (!oldLabel || newName.trim() === oldLabel) {
                setEditIndex(null);
                return;
            }

            const affectedStudysets = getAffectedStudysetsForLabel(oldLabel);
            if (affectedStudysets.length > 0) {
                setPendingEdit({ index, oldLabel, newLabel: newName.trim() });
                setCascadeAction('edit');
                setShowCascadePreview(true);
            } else {
                editLabel({
                    index,
                    oldLabel,
                    newLabel: newName.trim(),
                });
            }
        },
        [labels, getAffectedStudysetsForLabel, editLabel]
    );

    const handleDelete = useCallback(() => {
        const affectedStudysets = getAffectedStudysetsForDelete();
        if (affectedStudysets.length > 0) {
            setCascadeAction('delete');
            setShowCascadePreview(true);
        } else {
            const labelsToDelete = deleteIndices.flatMap(
                (i) => labels[i] ?? []
            );
            deleteLabel({ labelsToDelete });
        }
    }, [deleteIndices, labels, getAffectedStudysetsForDelete, deleteLabel]);

    const confirmDelete = useCallback(() => {
        const labelsToDelete = deleteIndices.flatMap((i) => labels[i] ?? []);
        deleteLabel({ labelsToDelete });
    }, [deleteIndices, labels, deleteLabel]);

    const handleDeleteToggle = useCallback((index: number) => {
        setDeleteIndices((prev) =>
            prev.includes(index)
                ? prev.filter((i) => i !== index)
                : [...prev, index]
        );
        setEditIndex(null);
    }, []);

    const handleEditStart = useCallback((index: number) => {
        setEditIndex(index);
        setDeleteIndices([]);
    }, []);

    const handleEditCancel = useCallback(() => {
        setEditIndex(null);
    }, []);

    const handleCloseCascadePreview = useCallback(() => {
        setShowCascadePreview(false);
        setCascadeAction(null);
        setPendingEdit(null);
    }, []);

    const handleConfirmCascade = useCallback(() => {
        if (cascadeAction === 'delete') {
            confirmDelete();
        } else if (cascadeAction === 'edit' && pendingEdit) {
            editLabel(pendingEdit);
        }
    }, [cascadeAction, confirmDelete, pendingEdit, editLabel]);

    const handleAssignLabel = useCallback(() => {
        if (!assignLabels.length || selectedStudysetUUIDs.length === 0) {
            return;
        }
        const overLimit = selectedStudysetUUIDs.some((uuid) => {
            const existing =
                studysets.find((set) => set.studysetUUID === uuid)?.labels ??
                [];
            return new Set([...existing, ...assignLabels]).size > 10;
        });
        if (overLimit) {
            toast.warning(t('create.labelsSoftLimitWarning'), {
                toastId: 'assign-labels-soft-limit',
            });
        }
        batchUpdateLabels({
            studysetUpdates: selectedStudysetUUIDs.map((uuid) => [
                uuid,
                assignLabels,
            ]),
            mode: 'add',
        });
    }, [assignLabels, selectedStudysetUUIDs, studysets, batchUpdateLabels, t]);

    const onClose = useCallback(() => {
        setLabelsDialogProps({
            open: false,
        });
        setEditIndex(null);
        setPendingEdit(null);
        setDeleteIndices([]);
        setShowCascadePreview(false);
        setSelectedTab('MANAGE');
    }, [setLabelsDialogProps]);

    const handleCreate = useCallback(
        (label: string, updateStudysetLabel: boolean) => {
            createLabel({
                label,
                studysetUUID: studysetUUID || undefined,
                updateStudysetLabel,
            });
        },
        [createLabel, studysetUUID]
    );

    const affectedItems = useMemo(() => {
        if (cascadeAction === 'edit' && pendingEdit) {
            return getAffectedStudysetsForLabel(pendingEdit.oldLabel);
        } else if (cascadeAction === 'delete') {
            return getAffectedStudysetsForDelete();
        }
        return [];
    }, [
        cascadeAction,
        pendingEdit,
        getAffectedStudysetsForLabel,
        getAffectedStudysetsForDelete,
    ]);

    return {
        open: labelsDialogProps.open,
        onClose,
        selectedTab,
        setSelectedTab,
        labels,
        studysets,
        selectedStudyset,
        userUUID,
        studysetUUID,
        editIndex,
        deleteIndices,
        selectedStudysetUUIDs,
        setSelectedStudysetUUIDs,
        assignLabels,
        setAssignLabels,
        validateName,
        handleCreate,
        handleEdit,
        handleDelete,
        handleDeleteToggle,
        handleEditStart,
        handleEditCancel,
        handleAssignLabel,
        isCreatingLabel,
        isEditingLabel,
        isDeletingLabel,
        isAssigningLabels,
        isPending:
            isCreatingLabel ||
            isEditingLabel ||
            isDeletingLabel ||
            isAssigningLabels,
        showCascadePreview,
        cascadeAction,
        affectedItems,
        handleCloseCascadePreview,
        handleConfirmCascade,
    };
};
