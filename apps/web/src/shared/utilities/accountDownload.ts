import { StudysetMetadataSchema } from 'shared/schemas';
import type { Card, StudysetMetadata } from 'shared/types';
import type { SetDetails } from './importSets';
import { normalizeCard } from './importUtils';

export type DownloadedSet = {
    title: string; // '' when the set had none
    cards: Card[];
    categories: string[];
    details: SetDetails;
    // Images and audio left out of each card.
    fileCounts: number[];
};

export type AccountDownload = {
    // Null when the download was made without study sets.
    sets: DownloadedSet[] | null;
    // Sets left out because they have no cards.
    emptySets: number;
};

const FORMAT = 'quizaroni-user-data';

type RawObject = Record<string, unknown>;

const isObject = (value: unknown): value is RawObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const asString = (value: unknown) => (typeof value === 'string' ? value : '');
const asStrings = (value: unknown) =>
    Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : [];

const readMetadata = (value: unknown): SetDetails['metadata'] => {
    // Only a check: its result would lose any setting the schema doesn't
    // list, such as one from a newer version.
    if (!StudysetMetadataSchema.safeParse(value).success) return undefined;
    const { publiclyViewable: _, ...metadata } = value as StudysetMetadata;
    return metadata;
};

const readSet = (raw: RawObject): DownloadedSet => {
    const { title, description, favorited } = raw;
    const metadata = readMetadata(raw.metadata);
    const fileCounts: number[] = [];
    // A card with an empty side is kept: a restore mustn't lose cards.
    const cards = (Array.isArray(raw.cards) ? raw.cards : [])
        .filter(isObject)
        .map((rawCard) => {
            const card = normalizeCard(
                rawCard,
                asString(rawCard.term),
                asString(rawCard.definition)
            );
            // The files belong to another account, so the server would refuse
            // a set that has them.
            fileCounts.push(card.files.length);
            return { ...card, files: [] };
        });
    return {
        title: asString(title).trim(),
        cards,
        categories: asStrings(raw.categories),
        details: {
            labels: asStrings(raw.labels),
            ...(typeof description === 'string' && { description }),
            ...(typeof favorited === 'boolean' && { favorited }),
            ...(metadata && { metadata }),
        },
        fileCounts,
    };
};

/** Reads the file from Download Data. Null when the text is something else. */
export const readAccountDownload = (text: string): AccountDownload | null => {
    if (!text.includes(FORMAT)) return null;
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isObject(data) || data.format !== FORMAT) return null;
    if (!Array.isArray(data.studysets)) return { sets: null, emptySets: 0 };

    const all = data.studysets.filter(isObject).map(readSet);
    const sets = all.filter((set) => set.cards.length > 0);
    return { sets, emptySets: all.length - sets.length };
};
