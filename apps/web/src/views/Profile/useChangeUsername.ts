import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { isHttpStatus } from 'state/api/apiClient';
import { useUpdateUsername } from 'state/api/usersAPI';

/** Saves a username and says how it went. Resolves to whether it worked. */
export const useChangeUsername = () => {
    const { t } = useTranslation('profile');
    const { mutateAsync, isPending } = useUpdateUsername();

    const changeUsername = useCallback(
        async (username: string): Promise<boolean> => {
            try {
                const result = await mutateAsync({ username });
                toast.success(t('account.usernameChanged', { username }));
                if (!result.studysetsRenameComplete) {
                    toast.warning(t('account.oldUsernameRemains'));
                }
                return true;
            } catch (err) {
                if (isHttpStatus(err, 409)) {
                    toast.error(t('account.usernameTaken'));
                } else if (isHttpStatus(err, 400)) {
                    toast.error(t('account.usernameRule'));
                } else {
                    toast.error(t('account.usernameChangeFailed'));
                }
                return false;
            }
        },
        [mutateAsync, t]
    );

    return { changeUsername, isPending };
};
