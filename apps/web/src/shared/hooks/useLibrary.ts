import { useQueryClient } from '@tanstack/react-query';
import { getLibraryStatus } from 'shared/utilities/libraryStatus';
import { useGetAllStudysets } from 'state/api/studysetsAPI';

/** The signed-in user's sets, and whether there are any to show. */
export const useLibrary = () => {
    const queryClient = useQueryClient();
    const library = useGetAllStudysets();
    const isInvalidated =
        queryClient.getQueryState(['studysets'])?.isInvalidated ?? false;
    return { library, status: getLibraryStatus(library, isInvalidated) };
};
