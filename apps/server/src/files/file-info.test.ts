import { afterEach, describe, expect, test } from 'bun:test';
import { type ImageCredit, readImageCredit } from '@quizaroni/shared-types';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { toPublicStudyset } from '../public/views';
import { toClassView } from '../studysets/class-view';
import { buildPublicCopy } from '../studysets/copy-public';
import { duplicateStudysets } from '../studysets/duplicate';
import {
    createStudyset,
    getStudyset,
    updateStudyset,
} from '../studysets/store';
import {
    addUser,
    openTestDb,
    rowOf,
    SET_ID,
    T0,
    T1,
} from '../testing/studysets';
import type { JsonObject } from '../users/metadata';

const CREDIT: ImageCredit = {
    provider: 'wikimedia',
    title: 'Mitochondrion.svg',
    author: '山田太郎',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Mitochondrion.svg',
};
const FORGED = { ...CREDIT, author: 'Someone else' };
const KEY = `${SET_ID}/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d`;
const COMBINED = '7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';

let current: ReturnType<typeof openTestDb> | undefined;
afterEach(() => {
    current?.close();
    current = undefined;
});

const cards = (credit?: unknown, key = KEY): JsonObject[] => [
    {
        cardUUID: 'c1',
        term: 't',
        definition: 'd',
        files: [
            {
                key,
                name: 'image.png',
                association: 'term',
                size: 1,
                ...(credit !== undefined && { credit }),
            },
        ],
    },
];

const write = (value: JsonObject[]) => ({
    fields: { cards: value },
    metadata: {},
});

const creditIn = (value: JsonObject[] | undefined) =>
    (value?.[0]?.files as { credit?: unknown }[])[0]?.credit;

function setup(credit?: unknown): { db: Db; owner: string } {
    current = openTestDb();
    const { db } = current;
    const owner = addUser(db, 'owner');
    createStudyset(
        db,
        owner,
        { studysetUUID: SET_ID, write: write(cards(credit)) },
        T0
    );
    return { db, owner };
}

describe('readImageCredit', () => {
    test('keeps a full credit and leaves out what is absent', () => {
        const full = { ...CREDIT, restrictions: 'trademarked' };
        expect(readImageCredit(full)).toEqual(full);
        const { author: _a, licenseUrl: _l, ...bare } = CREDIT;
        expect(Object.keys(readImageCredit(bare)!)).toEqual(Object.keys(bare));
    });

    test.each([
        'javascript:alert(1)',
        'http://commons.wikimedia.org/wiki/File:A.svg',
        'https://commons.wikimedia.org.evil.example/wiki/A',
        'https://commons.wikimedia.org@evil.example/',
        'https://commons.wikimedia.org',
        'https://evil.example/https://commons.wikimedia.org/',
        'https://commons.wikimedia.org/a\njavascript:alert(1)',
        ' https://commons.wikimedia.org/wiki/A',
    ])('refuses the source link %p', (sourceUrl) => {
        expect(readImageCredit({ ...CREDIT, sourceUrl })).toBeUndefined();
    });

    test('drops an unsafe licence link but keeps the credit', () => {
        expect(
            readImageCredit({ ...CREDIT, licenseUrl: 'javascript:alert(1)' })
        ).toEqual({ ...CREDIT, licenseUrl: undefined } as never);
    });

    test('drops unknown fields, long text and text-reordering marks', () => {
        const credit = readImageCredit({
            ...CREDIT,
            title: `a\u202eb\n${'x'.repeat(500)}`,
            extra: 'no',
        })!;
        expect(credit.title).toStartWith('a b');
        expect(credit.title.length).toBeLessThanOrEqual(300);
        expect(credit).not.toHaveProperty('extra');
    });

    test('refuses anything that is not a full credit', () => {
        for (const value of [null, 'x', [], {}, { ...CREDIT, title: ' ' }]) {
            expect(readImageCredit(value)).toBeUndefined();
        }
    });
});

describe('types on stored card files', () => {
    const typed = (contentType?: unknown): JsonObject[] => {
        const [card] = cards();
        const [file] = card!.files as JsonObject[];
        return [
            {
                ...card,
                files: [
                    { ...file, ...(contentType !== undefined && { contentType }) },
                ],
            },
        ];
    };
    const fileIn = (value: JsonObject[] | undefined) =>
        (value?.[0]?.files as JsonObject[])[0]!;
    const storeTyped = (contentType?: unknown) => {
        current = openTestDb();
        const owner = addUser(current.db, 'owner');
        createStudyset(
            current.db,
            owner,
            { studysetUUID: SET_ID, write: write(typed(contentType)) },
            T0
        );
        return { db: current.db, owner };
    };

    test('a save that drops or changes a type keeps the stored one', () => {
        const { db, owner } = storeTyped('audio/wav');
        for (const sent of [undefined, 'image/png', 'junk', 7]) {
            updateStudyset(db, owner, SET_ID, write(typed(sent)), T1);
            expect(fileIn(rowOf(db, SET_ID)?.cards).contentType).toBe(
                'audio/wav'
            );
        }
    });

    test('a retry that drops the type is not a conflict', () => {
        const { db, owner } = storeTyped('audio/wav');
        updateStudyset(
            db,
            owner,
            SET_ID,
            { fields: { title: 'New' }, metadata: {} },
            T1
        );
        const { revision } = rowOf(db, SET_ID)!;
        const saved = updateStudyset(
            db,
            owner,
            SET_ID,
            write(typed()),
            T1,
            revision - 1
        );
        expect(saved.status).toBe('ok');
        expect(rowOf(db, SET_ID)!.revision).toBe(revision);
    });

    test('a new file keeps only a type the server can store', () => {
        for (const bad of ['text/html', 'video/mp4', 7, null]) {
            const { db } = storeTyped(bad);
            expect(fileIn(rowOf(db, SET_ID)?.cards)).not.toHaveProperty(
                'contentType'
            );
            current?.close();
        }
        const { db } = storeTyped('audio/ogg');
        expect(fileIn(rowOf(db, SET_ID)?.cards).contentType).toBe('audio/ogg');
    });

    test('Combine from an app that drops types gets them back', () => {
        const { db, owner } = storeTyped('audio/wav');
        createStudyset(
            db,
            owner,
            { studysetUUID: COMBINED, write: write(typed()) },
            T1
        );
        const stored = fileIn(rowOf(db, COMBINED)?.cards);
        expect(stored.contentType).toBe('audio/wav');
        expect(stored.key as string).toStartWith(COMBINED);
    });

    test('duplicates, public copies and shared views carry the type', () => {
        const { db, owner } = storeTyped('audio/wav');
        const row = rowOf(db, SET_ID)!;
        const copied = duplicateStudysets(db, owner, [SET_ID], T1);
        if (copied.status !== 'ok') throw new Error(copied.status);
        expect(fileIn(copied.studysets[0]!.cards).contentType).toBe(
            'audio/wav'
        );
        expect(toPublicStudyset(row).cards[0]!.files).toEqual([
            {
                association: 'term',
                signedURL: `/api/files/${KEY}`,
                contentType: 'audio/wav',
            },
        ]);
        const shared = [
            toClassView(row, { publish: true }).cards,
            buildPublicCopy(row, {
                ownerId: owner,
                username: null,
                newUUID: COMBINED,
                now: T1,
            }).cards,
        ] as unknown as JsonObject[][];
        for (const view of shared) {
            expect(fileIn(view)).toMatchObject({
                name: 'Term audio',
                contentType: 'audio/wav',
            });
        }
    });
});

describe('credits on stored card files', () => {
    test('a save that drops or forges a credit keeps the stored one', () => {
        const { db, owner } = setup(CREDIT);
        for (const sent of [undefined, FORGED, 'junk']) {
            updateStudyset(db, owner, SET_ID, write(cards(sent)), T1);
            expect(creditIn(rowOf(db, SET_ID)?.cards)).toEqual(CREDIT);
        }
    });

    test('a retry that moves or drops the credit is not a conflict', () => {
        const { db, owner } = setup(CREDIT);
        updateStudyset(
            db,
            owner,
            SET_ID,
            { fields: { title: 'New' }, metadata: {} },
            T1
        );
        const revision = rowOf(db, SET_ID)!.revision;
        const [card] = cards();
        const [file] = card!.files as JsonObject[];
        const moved = [{ ...card, files: [{ credit: CREDIT, ...file }] }];
        for (const sent of [moved, cards()]) {
            const saved = updateStudyset(
                db,
                owner,
                SET_ID,
                write(sent),
                T1,
                revision - 1
            );
            expect(saved.status).toBe('ok');
            expect(rowOf(db, SET_ID)!.revision).toBe(revision);
        }
    });

    test('a new file keeps a well-formed credit and loses a bad one', () => {
        const bad = { ...CREDIT, sourceUrl: 'javascript:alert(1)' };
        const first = setup(CREDIT);
        expect(creditIn(rowOf(first.db, SET_ID)?.cards)).toEqual(CREDIT);
        current?.close();
        const second = setup(bad);
        expect(creditIn(rowOf(second.db, SET_ID)?.cards)).toBeUndefined();
    });

    test('Combine from an app that drops credits gets them back', () => {
        const { db, owner } = setup(CREDIT);
        createStudyset(
            db,
            owner,
            { studysetUUID: COMBINED, write: write(cards()) },
            T1
        );
        const stored = rowOf(db, COMBINED)?.cards;
        expect(creditIn(stored)).toEqual(CREDIT);
        expect((stored![0]!.files as { key: string }[])[0]!.key).toStartWith(
            COMBINED
        );
    });

    test('duplicates, public copies and shared views carry the credit', () => {
        const { db, owner } = setup(CREDIT);
        const row = rowOf(db, SET_ID)!;
        const copied = duplicateStudysets(db, owner, [SET_ID], T1);
        if (copied.status !== 'ok') throw new Error(copied.status);
        expect(creditIn(copied.studysets[0]!.cards)).toEqual(CREDIT);
        expect(
            creditIn(toPublicStudyset(row).cards as unknown as JsonObject[])
        ).toEqual(CREDIT);
        expect(creditIn(toClassView(row, { publish: true }).cards)).toEqual(
            CREDIT
        );
        expect(
            creditIn(
                buildPublicCopy(row, {
                    ownerId: owner,
                    username: null,
                    newUUID: COMBINED,
                    now: T1,
                }).cards
            )
        ).toEqual(CREDIT);
    });

    test('a bad credit already in the database is never sent out', () => {
        const { db, owner } = setup();
        const row = rowOf(db, SET_ID)!;
        const bad = { ...CREDIT, sourceUrl: 'javascript:alert(1)' };
        const stored = { ...row, cards: cards(bad) };
        db.update(studyset).set({ cards: stored.cards }).run();
        expect(creditIn(getStudyset(db, owner, SET_ID)?.cards)).toBeUndefined();
        const shared = toPublicStudyset(stored).cards[0]!.files[0]!;
        expect(Object.keys(shared)).toEqual(['association', 'signedURL']);
    });
});
