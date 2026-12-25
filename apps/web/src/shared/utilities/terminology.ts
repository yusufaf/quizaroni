import { DEFAULT_TERMINOLOGY, FORMAT_TERMINOLOGIES } from 'shared/constants';
import type { Studyset } from 'shared/types';

/** The set's names for its two sides, e.g. ["Question", "Answer"]. */
export const getTerminology = (
    studyset: Partial<Studyset>
): [string, string] => {
    const { terminology = DEFAULT_TERMINOLOGY, customTerminology = '' } =
        studyset.metadata ?? {};
    const names =
        terminology === FORMAT_TERMINOLOGIES.CUSTOM
            ? customTerminology
            : terminology;
    const [first = '', second = ''] = names
        .split('/')
        .map((name) => name.trim());
    return [first || 'Term', second || 'Definition'];
};
