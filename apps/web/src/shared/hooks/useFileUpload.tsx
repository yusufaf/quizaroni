import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { uploadCardFile } from 'state/api/uploadCardFile';
import { CardFileMetadata, UUID } from 'shared/types';

type UseFileUploadProps = {
    cardUUID?: UUID;
    studysetUUID?: UUID;
    /** `attached`: the server already added the file to the stored card. */
    onFileUploaded?: (file: CardFileMetadata, attached: boolean) => void;
};

const useFileUpload = ({
    cardUUID,
    studysetUUID,
    onFileUploaded,
}: UseFileUploadProps) => {
    const queryClient = useQueryClient();

    // Uploads one file after another; the first failure rejects, so the
    // caller can tell the user.
    const uploadFile = useCallback(
        async (files: File[], association: 'term' | 'definition') => {
            for (const file of files) {
                const { attached, ...metadata } = await uploadCardFile(file, {
                    studysetUUID,
                    cardUUID,
                    association,
                });
                // Complete attaches the file to the card server-side, so the
                // cached set and list are now stale. 'none' marks them stale
                // without refetching the open editor, which would re-seed it.
                void queryClient.invalidateQueries({
                    queryKey: ['studysets'],
                    refetchType: 'none',
                });
                onFileUploaded?.(
                    { ...metadata, association },
                    attached === true
                );
            }
        },
        [cardUUID, studysetUUID, onFileUploaded, queryClient]
    );

    return { uploadFile };
};

export default useFileUpload;
