import type { NamedColor } from 'shared/types';

/**
 * Last used first, then the ones never used here, newest first. Colors are
 * added to the end of the account's list, so that is its reverse.
 */
export const sortByRecentUse = (
    colors: NamedColor[],
    recentNames: string[]
): NamedColor[] => {
    const ranks = new Map(recentNames.map((name, i) => [name, i]));
    const rankOf = ({ name }: NamedColor) =>
        ranks.get(name) ?? recentNames.length;
    return [...colors].reverse().sort((a, b) => rankOf(a) - rankOf(b));
};
