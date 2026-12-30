import { describe, expect, test } from 'bun:test';
import { DEFAULT_STUDYSET_METADATA } from './updates';
import { toClassView } from './class-view';
import type { Row } from './store';

const SET = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';
const OTHER = '7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';
const CARD = '11111111-2222-4333-8444-555555555555';
const NOTE = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const TERM_FILE = 'a0000000-0000-4000-8000-000000000001';
const DEF_FILE = 'a0000000-0000-4000-8000-000000000002';
const STOLEN_FILE = 'a0000000-0000-4000-8000-000000000003';
const PDF_FILE = 'a0000000-0000-4000-8000-000000000004';
const T0 = new Date('2026-11-01T10:00:00.000Z');
const T1 = new Date('2026-11-02T10:00:00.000Z');
const T2 = new Date('2026-11-03T10:00:00.000Z');

const TOKEN = '0123456789abcdef0123456789abcdef';

function row(overrides: Partial<Row> = {}): Row {
    return {
        studysetUUID: SET,
        ownerId: 'teacher',
        username: 'mrs-k',
        title: 'Cells',
        description: 'Unit 3',
        favorited: true,
        cards: [
            {
                cardUUID: CARD,
                term: 'Mitochondria',
                definition: 'Powerhouse',
                categories: ['bio', 7],
                important: true,
                notes: [{ noteUUID: NOTE, text: 'private teacher note' }],
                backgroundColor: '#fff',
                textColor: 3,
                secretField: 'nope',
                files: [
                    {
                        key: `${SET}/${TERM_FILE}`,
                        name: 'my-photo.png',
                        association: 'term',
                        size: 1234,
                        signedURL: 'https://old.example/term.png',
                    },
                    {
                        key: `${SET}/${DEF_FILE}`,
                        name: 'another.png',
                        association: 'definition',
                    },
                    {
                        key: `${OTHER}/${STOLEN_FILE}`,
                        name: 'x',
                        association: 'term',
                        size: 1,
                    },
                    {
                        key: `${SET}/${PDF_FILE}`,
                        name: 'notes.pdf',
                        association: 'notes',
                        size: 1,
                    },
                ],
            },
            'not a card' as unknown as Record<string, unknown>,
        ],
        categories: ['bio'],
        labels: ['teacher-label'],
        metadata: {
            terminology: 'Word/Meaning',
            notesSortBy: 'newest',
            viewSetLayout: 'grid',
            emailOnSave: true,
        },
        lastViewed: T2,
        createdAt: T0,
        updatedAt: T1,
        subject: 'science',
        isPublic: false,
        publishedAt: null,
        featuredAt: null,
        hiddenAt: null,
        shareToken: TOKEN,
        saveCount: 4,
        revision: 7,
        copiedFrom: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        credits: null,
        ...overrides,
    };
}

const ON = { publish: true };

describe('toClassView', () => {
    test("strips the teacher's notes, labels, favorite and important flag", () => {
        const view = toClassView(row(), ON);
        expect(view.favorited).toBe(false);
        expect(view.labels).toEqual([]);
        expect(view.cards).toHaveLength(1);
        expect(view.cards[0]!.notes).toEqual([]);
        expect(view.cards[0]!.important).toBe(false);
    });

    test("never names the owner's share link", () => {
        expect(JSON.stringify(toClassView(row(), ON))).not.toContain(TOKEN);
    });

    test('keeps only known card fields', () => {
        const card = toClassView(row(), ON).cards[0]!;
        expect(Object.keys(card).sort()).toEqual(
            [
                'backgroundColor',
                'cardUUID',
                'categories',
                'definition',
                'files',
                'important',
                'notes',
                'term',
            ].sort()
        );
        expect(card).toMatchObject({
            cardUUID: CARD,
            term: 'Mitochondria',
            definition: 'Powerhouse',
            categories: ['bio'],
            backgroundColor: '#fff',
        });
    });

    test('keeps only shown term and definition images under the set', () => {
        const files = toClassView(row(), ON).cards[0]!.files as unknown[];
        expect(files).toEqual([
            {
                key: `${SET}/${TERM_FILE}`,
                association: 'term',
                size: 1234,
                name: 'Term image',
                signedURL: `/api/files/${SET}/${TERM_FILE}`,
            },
            {
                key: `${SET}/${DEF_FILE}`,
                association: 'definition',
                size: 0,
                name: 'Definition image',
                signedURL: `/api/files/${SET}/${DEF_FILE}`,
            },
        ]);
    });

    test('keeps the languages, if valid', () => {
        const { metadata } = toClassView(
            row({
                metadata: { termLanguage: 'es', definitionLanguage: '<b>' },
            }),
            ON
        );
        expect(metadata.termLanguage).toBe('es');
        expect(metadata).not.toHaveProperty('definitionLanguage');
    });

    test('keeps only the default metadata keys', () => {
        const { metadata } = toClassView(row(), ON);
        expect(Object.keys(metadata).sort()).toEqual(
            Object.keys(DEFAULT_STUDYSET_METADATA).sort()
        );
        expect(metadata.terminology).toBe('Word/Meaning');
        expect(metadata.publiclyViewable).toBe(false);
    });

    test('reports publiclyViewable from the listed rule', () => {
        const listed = toClassView(
            row({ isPublic: true, publishedAt: T0 }),
            ON
        );
        expect(listed.metadata.publiclyViewable).toBe(true);
        expect(listed.publishedAt).toBe(T0.toISOString());
    });

    test('reports publiclyViewable false for a listed set while publishing is off', () => {
        const view = toClassView(row({ isPublic: true, publishedAt: T0 }), {
            publish: false,
        });
        expect(view.metadata.publiclyViewable).toBe(false);
    });

    test("uses updatedAt as lastViewed and drops copiedFrom", () => {
        const view = toClassView(row(), ON);
        expect(view.lastViewed).toBe(T1.toISOString());
        expect(view.updatedAt).toBe(T1.toISOString());
        expect(view.createdAt).toBe(T0.toISOString());
        expect(view).not.toHaveProperty('copiedFrom');
        expect(view.subject).toBe('science');
        expect(view.userUUID).toBe('teacher');
        expect(view.username).toBe('mrs-k');
    });

    test('never carries a field it does not list', () => {
        const view = toClassView(row(), ON);
        expect(Object.keys(view).sort()).toEqual(
            [
                'cards',
                'categories',
                'createdAt',
                'description',
                'favorited',
                'labels',
                'lastViewed',
                'metadata',
                'studysetUUID',
                'subject',
                'title',
                'updatedAt',
                'userUUID',
                'username',
            ].sort()
        );
    });
});
