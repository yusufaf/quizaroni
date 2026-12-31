import { useState, useCallback, useEffect } from 'react';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useGlobalStore } from 'state/stores/global';
import {
    USER_METADATA_SAVE_KEY,
    useGetUser,
    useUpdateUserMetadata,
} from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { useNamedColorUse } from 'state/stores/namedColorUse';
import { ErrorInfo } from 'shared/components/MetadataDialogs';

export const useNamedColorsDialog = () => {
    const { namedColorsDialogProps, setNamedColorsDialogProps } =
        useGlobalStore();

    const { data: userData = DEFAULT_USER_RESPONSE, isFetching } = useGetUser({
        enabled: namedColorsDialogProps.open,
    });
    const { mutate: updateMetadata } = useUpdateUserMetadata();
    // Each save sends the whole list, so until the saved one is loaded another
    // save would undo it. Includes a save from before the dialog was reopened.
    const queryClient = useQueryClient();
    const savesRunning = useIsMutating({ mutationKey: USER_METADATA_SAVE_KEY });
    const isSaving =
        savesRunning > 0 ||
        (isFetching &&
            Boolean(queryClient.getQueryState(['user'])?.isInvalidated));
    const recordUse = useNamedColorUse((state) => state.recordUse);

    const [color, setColor] = useState<string>(
        // Empty when the card has no color, which the picker shows as black.
        namedColorsDialogProps.color || '#000000'
    );
    const [name, setName] = useState('');
    const [errorInfo, setErrorInfo] = useState<ErrorInfo>(null);
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [deleteIndices, setDeleteIndices] = useState<number[]>([]);

    const namedColors = userData.user?.metadata?.namedColors ?? [];
    const userUUID = userData.user?.userUUID ?? '';

    // Reset form when dialog opens
    useEffect(() => {
        if (namedColorsDialogProps.open) {
            setName('');
            setErrorInfo(null);
            setEditIndex(null);
            setDeleteIndices([]);
            if (namedColorsDialogProps.color) {
                setColor(namedColorsDialogProps.color);
            }
        }
    }, [namedColorsDialogProps.open, namedColorsDialogProps.color]);

    const validateName = useCallback(
        (value: string, excludeIndex?: number): ErrorInfo => {
            const name = value.trim();
            if (!name) {
                return { helperText: 'Name cannot be empty' };
            }
            const isDuplicate = namedColors.some(
                (nc, i) => nc.name === name && i !== excludeIndex
            );
            if (isDuplicate) {
                return { helperText: 'Color with that name already exists' };
            }
            return null;
        },
        [namedColors]
    );

    const handleNameChange = useCallback(
        (value: string) => {
            setName(value);
            setErrorInfo(validateName(value));
        },
        [validateName]
    );

    const handleColorChange = useCallback((e: any) => {
        const { hex } = e;
        setColor(hex);
    }, []);

    const handleCreate = useCallback(() => {
        if (!userUUID || !name.trim() || errorInfo || isSaving) {
            return;
        }
        const newColorObject = {
            color,
            name: name.trim(),
        };
        const newNamedColors = [...namedColors, newColorObject];
        // Not in onSuccess, which is skipped if the dialog closes first.
        recordUse(userUUID, newColorObject.name);
        updateMetadata(
            {
                updates: {
                    namedColors: newNamedColors,
                },
            },
            {
                onSuccess: () => {
                    setName('');
                    setColor('#000000');
                    setErrorInfo(null);
                },
            }
        );
    }, [
        userUUID,
        name,
        color,
        errorInfo,
        isSaving,
        namedColors,
        recordUse,
        updateMetadata,
    ]);

    const handleEdit = useCallback(
        (index: number, newName: string) => {
            if (!userUUID || isSaving) {
                return;
            }
            const selectedColor = namedColors[index];
            if (!selectedColor) {
                return;
            }
            // Don't make network call if nothing changed
            if (
                newName === selectedColor.name &&
                color === selectedColor.color
            ) {
                setEditIndex(null);
                return;
            }

            const newNamedColors = [...namedColors];
            newNamedColors[index] = {
                name: newName.trim(),
                color: color, // Use the current color from picker
            };
            recordUse(userUUID, newName.trim());
            updateMetadata(
                {
                    updates: {
                        namedColors: newNamedColors,
                    },
                },
                {
                    onSuccess: () => {
                        setEditIndex(null);
                    },
                }
            );
        },
        [userUUID, namedColors, color, isSaving, recordUse, updateMetadata]
    );

    const handleDelete = useCallback(() => {
        if (!userUUID || isSaving || deleteIndices.length === 0) {
            return;
        }
        // Fix: Filter OUT the deleted indices (bug in original code)
        const newNamedColors = namedColors.filter(
            (_, index) => !deleteIndices.includes(index)
        );
        updateMetadata(
            {
                updates: {
                    namedColors: newNamedColors,
                },
            },
            {
                onSuccess: () => {
                    setDeleteIndices([]);
                },
            }
        );
    }, [userUUID, namedColors, deleteIndices, isSaving, updateMetadata]);

    const handleDeleteToggle = useCallback((index: number) => {
        setDeleteIndices((prev) =>
            prev.includes(index)
                ? prev.filter((i) => i !== index)
                : [...prev, index]
        );
        setEditIndex(null);
    }, []);

    const handleEditStart = useCallback(
        (index: number) => {
            setEditIndex(index);
            setDeleteIndices([]);
            // Set color picker to the color being edited
            const colorToEdit = namedColors[index];
            if (colorToEdit) {
                setColor(colorToEdit.color);
            }
        },
        [namedColors]
    );

    const handleEditCancel = useCallback(() => {
        setEditIndex(null);
    }, []);

    const onClose = useCallback(() => {
        setNamedColorsDialogProps({
            open: false,
        });
    }, [setNamedColorsDialogProps]);

    return {
        open: namedColorsDialogProps.open,
        onClose,
        showList: Boolean(namedColorsDialogProps.showList),
        color,
        setColor: handleColorChange,
        name,
        handleNameChange,
        errorInfo,
        namedColors,
        editIndex,
        deleteIndices,
        validateName,
        handleCreate,
        handleEdit,
        handleDelete,
        handleDeleteToggle,
        handleEditStart,
        handleEditCancel,
        isSaving,
    };
};
