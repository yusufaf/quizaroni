import { expect, test } from 'vite-plus/test';
import { toStudiedSet } from './publicStudyset';

const labels = { term: 'Term image', definition: 'Definition image' };
const set = (updatedAt: string | null) => ({
    title: 'Cells',
    description: '',
    username: null,
    subject: null,
    publishedAt: null,
    updatedAt,
    cards: [
        {
            term: 'a',
            definition: '1',
            files: [
                {
                    association: 'definition' as const,
                    signedURL: 'https://x/d',
                },
            ],
        },
        { term: 'a', definition: '1', files: [] },
    ],
});

test('gives each card its own ID, and new ones once the set is edited', () => {
    const ids = (updatedAt: string | null) =>
        toStudiedSet('s1', set(updatedAt), labels).cards.map((c) => c.cardUUID);
    const before = ids('2026-10-01T12:00:00.000Z');
    expect(new Set(before).size).toBe(2);
    expect(ids('2026-10-01T12:00:00.000Z')).toEqual(before);
    expect(ids('2026-10-02T12:00:00.000Z')).not.toEqual(before);
    expect(new Set(ids(null)).size).toBe(2);
});

test('keeps the languages its sides are read in', () => {
    const languages = { termLanguage: 'es' };
    const studied = toStudiedSet('s1', { ...set(null), languages }, labels);
    expect(studied.metadata).toEqual(languages);
});

test("names a card's files", () => {
    const [card] = toStudiedSet('s1', set(null), labels).cards;
    expect(card?.files).toMatchObject([
        { association: 'definition', name: 'Definition image' },
    ]);
});
