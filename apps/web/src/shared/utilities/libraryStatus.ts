import type { UseQueryResult } from '@tanstack/react-query';
import type { GetAllStudysetsResponse } from 'shared/types';
import { isCompleteStudyset } from 'state/api/studysetsAPI';

export type LibraryStatus = 'loading' | 'failed' | 'empty' | 'ready';

type LibraryQuery = Pick<
    UseQueryResult<GetAllStudysetsResponse>,
    'data' | 'isError' | 'isFetching' | 'isPaused'
>;

export const hasCompleteStudysets = (studysets: unknown): boolean =>
    Array.isArray(studysets) && studysets.some(isCompleteStudyset);

export const getLibraryStatus = (
    { data, isError, isFetching, isPaused }: LibraryQuery,
    isInvalidated: boolean
): LibraryStatus => {
    if (hasCompleteStudysets(data?.studysets)) return 'ready';
    // Not `isLoading`: a query paused offline isn't loading and has no data,
    // and must not read as "no sets".
    if (data === undefined) return isError ? 'failed' : 'loading';
    // A list that's only old still counts, so the empty state doesn't
    // disappear on every background refetch, or when one fails.
    if (!isInvalidated) return 'empty';
    // Sets were made since this empty list was cached, such as by an import.
    if (isFetching || isPaused) return 'loading';
    return isError ? 'failed' : 'empty';
};
