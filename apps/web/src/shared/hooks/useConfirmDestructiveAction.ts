import { useEffect, useRef } from 'react';
import { INITIAL_CONFIRM_DIALOG_PROPS } from 'shared/constants';
import type { ConfirmDialogProps } from 'shared/types';
import { useGlobalStore } from 'state/stores/global';

type Action = Pick<
    ConfirmDialogProps,
    'title' | 'dialogMessage' | 'confirmButtonText'
> & { onConfirm: () => void };

export const useConfirmDestructiveAction = (
    contextKey: string,
    confirm?: boolean
) => {
    const pending = useRef<ConfirmDialogProps | null>(null);

    useEffect(
        () => () => {
            const { confirmDialogProps, setConfirmDialogProps } =
                useGlobalStore.getState();
            // Back navigation must discard this action without closing another dialog.
            if (confirmDialogProps === pending.current) {
                setConfirmDialogProps({ ...INITIAL_CONFIRM_DIALOG_PROPS });
            }
            pending.current = null;
        },
        [contextKey]
    );

    return (action: Action) => {
        if (confirm === false) {
            action.onConfirm();
            return;
        }

        const dialog = { ...action, open: true, type: '', destructive: true };
        pending.current = dialog;
        useGlobalStore.getState().setConfirmDialogProps(dialog);
    };
};
