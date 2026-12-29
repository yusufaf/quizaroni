/** The language each side of a set's cards is in, as BCP 47 tags. */
export type SetLanguages = {
    /** '' or missing when the owner hasn't set one. */
    termLanguage?: string;
    definitionLanguage?: string;
};

export const LANGUAGE_SIDES = ['termLanguage', 'definitionLanguage'] as const;

const LANGUAGE_TAG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
const MAX_TAG_LENGTH = 35;

const readTag = (value: unknown): string | undefined =>
    typeof value === 'string' &&
    value.length <= MAX_TAG_LENGTH &&
    LANGUAGE_TAG.test(value)
        ? value
        : undefined;

/** The languages stored in a set's metadata, without any that aren't valid. */
export function readSetLanguages(metadata: unknown): SetLanguages {
    if (typeof metadata !== 'object' || metadata === null) return {};
    const stored = metadata as Record<string, unknown>;
    const termLanguage = readTag(stored.termLanguage);
    const definitionLanguage = readTag(stored.definitionLanguage);
    return {
        ...(termLanguage && { termLanguage }),
        ...(definitionLanguage && { definitionLanguage }),
    };
}

/** The languages after every card's sides are swapped. */
export const swapSetLanguages = ({
    termLanguage = '',
    definitionLanguage = '',
}: SetLanguages): Required<SetLanguages> => ({
    termLanguage: definitionLanguage,
    definitionLanguage: termLanguage,
});
