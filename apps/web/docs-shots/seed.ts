import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { post, signInOrSignUp } from '../smoke/account';

const DAY = 86_400_000;

type SeedCard = {
    term: string;
    definition: string;
    categories?: string[];
    important?: boolean;
    /** Days until the next review, negative when overdue. Left out: a new card. */
    due?: number;
    mastered?: boolean;
};

/**
 * Signs in as Sam, who has whatever sets the file already made. Pass another
 * `login` for an account of its own, where only its sets show.
 */
export async function signIn(page: Page, login = 'sam', name = 'Sam Rivera') {
    // An address per account: sign-ups and session checks are limited by it.
    const host = [...login].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 250;
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': `192.0.2.${host}` });
    await signInOrSignUp(page, { email: `${login}@example.com`, name });
}

/** Makes a set with its review progress, and returns its id. */
export async function createSet(
    page: Page,
    {
        cards,
        ...updates
    }: { title: string; cards: SeedCard[]; [key: string]: unknown }
): Promise<string> {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const studysetUUID: string = studyset.studysetUUID;
    const withIds = cards.map((card) => ({ ...card, cardUUID: randomUUID() }));
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: {
            ...updates,
            cards: withIds.map((card) => ({
                cardUUID: card.cardUUID,
                term: card.term,
                definition: card.definition,
                categories: card.categories ?? [],
                files: [],
                important: card.important ?? false,
                notes: [],
            })),
        },
    });
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: { notesDrawerInitial: 'closed' },
        isMetadataUpdate: true,
    });
    const studied = withIds.filter((card) => card.due !== undefined);
    if (studied.length) {
        await post(page, 'progress/sync', {
            rows: studied.map((card) => ({
                cardUUID: card.cardUUID,
                studysetUUID,
                lastStudied: new Date(Date.now() - 4 * DAY).toISOString(),
                nextReview: new Date(
                    Date.now() + card.due! * DAY
                ).toISOString(),
                stability: card.mastered ? 40 : 4,
                difficulty: 5,
                state: 'Review',
                reps: 3,
                lapses: 0,
                scheduledDays: 4,
                learningSteps: 0,
                masteryLevel: card.mastered ? 'mastered' : 'review',
            })),
            resets: [],
        });
    }
    return studysetUUID;
}

export const SPANISH = {
    title: 'Spanish: everyday nouns',
    description: 'Common nouns with their articles',
    labels: ['Spanish A1'],
    metadata: { termLanguage: 'es', definitionLanguage: 'en' },
    cards: [
        { term: 'el perro', definition: 'the dog', due: -2 },
        { term: 'el gato', definition: 'the cat', due: -1 },
        { term: 'la casa', definition: 'the house', due: -1 },
        { term: 'el árbol', definition: 'the tree', due: 2 },
        { term: 'el avión', definition: 'the airplane', due: 3 },
        {
            term: 'la escuela',
            definition: 'the school',
            due: 30,
            mastered: true,
        },
        { term: 'el pingüino', definition: 'the penguin' },
        { term: 'la montaña', definition: 'the mountain' },
    ],
} satisfies Parameters<typeof createSet>[1];

export const CAPITALS = {
    title: 'World capitals',
    description: 'Five to start with',
    cards: [
        { term: 'France', definition: 'Paris' },
        { term: 'Japan', definition: 'Tokyo' },
        { term: 'Kenya', definition: 'Nairobi' },
        { term: 'Canada', definition: 'Ottawa' },
        { term: 'Peru', definition: 'Lima' },
    ],
} satisfies Parameters<typeof createSet>[1];

export const BIOLOGY = {
    title: 'Cell biology',
    description: 'Parts of the cell and what they do',
    labels: ['Biology'],
    categories: ['Organelles', 'Transport'],
    cards: [
        {
            term: 'Mitochondrion',
            definition: 'Makes most of the energy a cell uses',
            categories: ['Organelles'],
            due: -1,
        },
        {
            term: 'Ribosome',
            definition: 'Builds proteins',
            categories: ['Organelles'],
            due: -1,
        },
        {
            term: 'Nucleus',
            definition: "Holds the cell's DNA",
            categories: ['Organelles'],
            due: 3,
        },
        {
            term: 'Diffusion',
            definition: 'Movement from high to low concentration',
            categories: ['Transport'],
            due: 5,
        },
        {
            term: 'Osmosis',
            definition: 'Diffusion of water through a membrane',
            categories: ['Transport'],
        },
    ],
} satisfies Parameters<typeof createSet>[1];
