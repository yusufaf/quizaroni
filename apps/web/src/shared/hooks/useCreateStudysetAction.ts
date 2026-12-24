import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { LOADING_ACTIONS } from 'shared/constants';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { useCreateStudyset } from 'state/api/studysetsAPI';
import { useGlobalStore } from 'state/stores/global';

type Options = {
    /** Runs before the mutation starts, e.g. closing a drawer. */
    onStart?: () => void;
};

/**
 * Creates an empty studyset and opens its editor. Shared by the desktop nav
 * button, the mobile drawer and the mobile bottom bar so the loading-indicator
 * bookkeeping lives in exactly one place.
 */
export const useCreateStudysetAction = ({ onStart }: Options = {}) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const setLoadingAdd = useGlobalStore((state) => state.setLoadingAdd);
    const setLoadingRemove = useGlobalStore((state) => state.setLoadingRemove);
    const { mutateAsync: createStudyset, isPending } =
        useCreateStudyset('blank');

    const createAndOpen = useCallback(async () => {
        onStart?.();
        setLoadingAdd(LOADING_ACTIONS.CREATE_STUDYSET);
        try {
            const { studyset } = await createStudyset();
            void navigate(`/edit/${studyset.studysetUUID}`);
        } catch (error) {
            console.error('Error creating studyset:', error);
            toast.error(t(accountLimitMessage(error) ?? 'errors.createFailed'), {
                position: toast.POSITION.BOTTOM_LEFT,
                toastId: 'createStudyset:failed',
            });
        } finally {
            setLoadingRemove(LOADING_ACTIONS.CREATE_STUDYSET);
        }
    }, [createStudyset, navigate, onStart, setLoadingAdd, setLoadingRemove, t]);

    return { createAndOpen, isPending };
};
