import { afterEach, describe, expect, test } from 'bun:test';
import {
    allowsAI,
    hasLicenseConflict,
    MAX_TEXTBOOK_CREDITS,
    mergeTextbookCredits,
    readTextbookCredit,
    readTextbookCredits,
    setLicense,
    textbookSlug,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { studyset } from '../db/schema';
import {
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import {
    bookCredit,
    COMPLETE_CARDS,
    createSet,
    getSet,
    listSets,
    okJson,
    OTHER_ID,
    PHRASEBOOK_CREDIT,
    rowOf,
    SET_ID,
    SPANISH_CREDIT,
    type StudysetJson,
    studysetPost as post,
} from '../testing/studysets';
import { toClassView } from './class-view';

const BIOLOGY = bookCredit('biology-2e');
const CHEMISTRY = bookCredit('chemistry-2e');

let current: RouteHarness | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

async function setup() {
    const h = await createRouteHarness({ publish: true });
    current = h;
    const { cookie } = await signUp(h);
    const create = (credits: unknown, studysetUUID = SET_ID) =>
        post(h, '/create-studyset', {
            cookie,
            body: {
                studyset: {
                    studysetUUID,
                    title: 'Cells',
                    cards: COMPLETE_CARDS,
                    credits,
                },
            },
        });
    const update = (updates: unknown, extra: object = {}) =>
        post(h, '/update-studyset', {
            cookie,
            body: { studysetUUID: SET_ID, updates, ...extra },
        });
    const stored = () => rowOf(h.db, SET_ID)?.credits;
    return { h, cookie, create, update, stored };
}

describe('readTextbookCredit', () => {
    test('rebuilds a credit field by field', () => {
        expect(readTextbookCredit({ ...BIOLOGY, extra: 1 })).toEqual(BIOLOGY);
    });

    test.each([
        ['another provider', { provider: 'other' }],
        ['no title', { title: ' \u202e ' }],
        ['an unknown license', { license: 'CC BY-ND 4.0' }],
        ['an inherited key as the license', { license: 'constructor' }],
        [
            "another license's link",
            { licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
        ],
        ['another site', { url: 'https://example.com/books/a/pages/b' }],
        [
            'a lookalike host',
            { url: 'https://openstax.org.example.com/books/a/pages/b' },
        ],
        ['another scheme', { url: 'javascript:alert(1)' }],
        ['a query', { url: `${BIOLOGY.url}?next=//example.com` }],
        ['a trailing newline', { url: `${BIOLOGY.url}\n` }],
    ])('refuses %s', (_, change) => {
        expect(readTextbookCredit({ ...BIOLOGY, ...change })).toBeUndefined();
    });
});

describe('sources', () => {
    test.each([
        ['uiowa', SPANISH_CREDIT, 'elementary-spanish-i'],
        ['wikivoyage', PHRASEBOOK_CREDIT, 'french-phrasebook'],
        [
            'a hyphenated phrasebook',
            {
                ...PHRASEBOOK_CREDIT,
                url: 'https://en.wikivoyage.org/wiki/Serbo-Croatian_phrasebook',
            },
            'serbo-croatian-phrasebook',
        ],
    ])('reads a credit from %s', (_, credit, slug) => {
        expect(readTextbookCredit({ ...credit, extra: 1 })).toEqual(credit);
        expect(textbookSlug(credit)).toBe(slug);
    });

    test.each([
        ['authors missing', { ...SPANISH_CREDIT, authors: ' ' }],
        [
            "another source's provider",
            { ...SPANISH_CREDIT, provider: 'openstax' },
        ],
        ["another source's address", { ...SPANISH_CREDIT, url: BIOLOGY.url }],
        [
            'a license the source never uses',
            {
                ...PHRASEBOOK_CREDIT,
                license: SPANISH_CREDIT.license,
                licenseUrl: SPANISH_CREDIT.licenseUrl,
            },
        ],
        [
            'any other page of the wiki',
            {
                ...PHRASEBOOK_CREDIT,
                url: 'https://en.wikivoyage.org/wiki/User:Me/x_phrasebook',
            },
        ],
        ['an inherited key', { ...SPANISH_CREDIT, provider: 'constructor' }],
    ])('refuses %s', (_, credit) => {
        expect(readTextbookCredit(credit)).toBeUndefined();
    });

    test('leaves out authors where the source names none', () => {
        expect(readTextbookCredit({ ...BIOLOGY, authors: 'Me' })).toEqual(
            BIOLOGY
        );
    });

    test('only OpenStax keeps its books out of AI tools', () => {
        expect(allowsAI(null)).toBe(true);
        expect(allowsAI([SPANISH_CREDIT, PHRASEBOOK_CREDIT])).toBe(true);
        expect(allowsAI([SPANISH_CREDIT, BIOLOGY])).toBe(false);
    });

    test('a ShareAlike license covers the set, unless there are two', () => {
        expect(setLicense(undefined)).toBeUndefined();
        expect(setLicense([SPANISH_CREDIT])).toBe('CC BY 4.0');
        const spanish = [SPANISH_CREDIT, PHRASEBOOK_CREDIT];
        expect(setLicense(spanish)).toBe('CC BY-SA 4.0');
        expect(hasLicenseConflict(spanish)).toBe(false);
        expect(setLicense([SPANISH_CREDIT, BIOLOGY])).toBe('CC BY-NC-SA 4.0');
        expect(hasLicenseConflict([PHRASEBOOK_CREDIT, BIOLOGY])).toBe(true);
    });
});

describe('lists of credits', () => {
    test('merging keeps the first credit for a book', () => {
        const renamed = { ...BIOLOGY, title: 'Renamed' };
        const otherPage = {
            ...BIOLOGY,
            url: 'https://openstax.org/books/biology-2e/pages/4-introduction',
        };
        expect(
            mergeTextbookCredits([BIOLOGY], undefined, [
                renamed,
                otherPage,
                CHEMISTRY,
            ])
        ).toEqual([BIOLOGY, CHEMISTRY]);
    });

    test('a full list keeps what it had', () => {
        const full = Array.from({ length: MAX_TEXTBOOK_CREDITS }, (_, i) =>
            bookCredit(`book-${i}`)
        );
        expect(mergeTextbookCredits(full, [BIOLOGY])).toEqual(full);
    });

    test('reading drops what is not a credit, and has none for an empty list', () => {
        expect(readTextbookCredits([null, BIOLOGY, 'x'])).toEqual([BIOLOGY]);
        for (const value of [undefined, null, {}, [], [{}]]) {
            expect(readTextbookCredits(value)).toBeUndefined();
        }
    });
});

describe('saving', () => {
    test('a create stores credits, and reads carry them', async () => {
        const { h, cookie, create } = await setup();
        const made = await okJson<{ studyset: StudysetJson }>(
            create([BIOLOGY])
        );
        expect(made.studyset.credits).toEqual([BIOLOGY]);
        expect((await getSet(h, cookie, SET_ID)).credits).toEqual([BIOLOGY]);
        expect((await listSets(h, cookie))[0]!.credits).toEqual([BIOLOGY]);
    });

    test('a set without credits has no credits key', async () => {
        const { h, cookie, create, stored } = await setup();
        await okJson(create([]));
        expect(stored()).toBeNull();
        expect(await getSet(h, cookie, SET_ID)).not.toHaveProperty('credits');
    });

    test.each([
        ['one bad credit', [BIOLOGY, { ...CHEMISTRY, url: 'x' }]],
        ['no list', BIOLOGY],
        ['null', null],
        [
            'too many',
            Array.from({ length: MAX_TEXTBOOK_CREDITS + 1 }, (_, i) =>
                bookCredit(`book-${i}`)
            ),
        ],
    ])('refuses %s with a 400 and saves nothing', async (_, credits) => {
        const { create, update, stored } = await setup();
        expect((await create(credits)).status).toBe(400);
        expect(stored()).toBeUndefined();
        await okJson(create([BIOLOGY]));
        expect((await update({ title: 'New', credits })).status).toBe(400);
        expect(stored()).toEqual([BIOLOGY]);
    });

    test('an update adds credits but never removes or changes one', async () => {
        const { create, update, stored } = await setup();
        await okJson(create([BIOLOGY]));
        for (const updates of [
            { credits: [] },
            { cards: [] },
            { title: 'Mine' },
            { credits: [{ ...BIOLOGY, title: 'Renamed' }] },
            { metadata: { credits: [] } },
        ]) {
            await okJson(update(updates));
            expect(stored()).toEqual([BIOLOGY]);
        }
        await okJson(update({ credits: [] }, { isMetadataUpdate: true }));
        await okJson(update({ credits: [CHEMISTRY] }));
        expect(stored()).toEqual([BIOLOGY, CHEMISTRY]);
    });

    test('a repeated create adds too', async () => {
        const { create, stored } = await setup();
        await okJson(create([BIOLOGY]));
        await okJson(create([CHEMISTRY]));
        await okJson(create(undefined));
        expect(stored()).toEqual([BIOLOGY, CHEMISTRY]);
    });

    test('adding a credit is not a conflicting change', async () => {
        const { create, update, stored } = await setup();
        await okJson(create([BIOLOGY]));
        await okJson(update({ title: 'Edited' }));
        await okJson(update({ credits: [CHEMISTRY] }, { baseRevision: 0 }));
        expect(stored()).toEqual([BIOLOGY, CHEMISTRY]);
    });
});

describe('copies and views keep the credits', () => {
    test('duplicate, one or many', async () => {
        const { h, cookie, create } = await setup();
        await okJson(create([BIOLOGY]));
        const one = await okJson<{ studyset: StudysetJson }>(
            post(h, '/duplicate-studyset', {
                cookie,
                body: { studysetUUID: SET_ID },
            })
        );
        const many = await okJson<{ studysetUUIDs: string[] }>(
            post(h, '/batch-duplicate-studysets', {
                cookie,
                body: { studysetUUIDs: [SET_ID] },
            })
        );
        expect(one.studyset.credits).toEqual([BIOLOGY]);
        expect(rowOf(h.db, many.studysetUUIDs[0]!)!.credits).toEqual([BIOLOGY]);
    });

    test('the public page, Explore and a saved public copy', async () => {
        const { h, cookie, create } = await setup();
        await okJson(create([BIOLOGY]));
        await okJson(create(undefined, OTHER_ID));
        for (const studysetUUID of [SET_ID, OTHER_ID]) {
            await okJson(
                post(h, '/publish-studyset', {
                    cookie,
                    body: { studysetUUID, subject: 'science' },
                })
            );
        }
        h.db.update(studyset)
            .set({ featuredAt: new Date() })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();

        const page = await okJson<{ studyset: StudysetJson }>(
            apiGet(h, `/api/public/studyset/${SET_ID}`)
        );
        expect(page.studyset.credits).toEqual([BIOLOGY]);
        for (const query of ['', '?featured=1']) {
            const { items } = await okJson<{ items: StudysetJson[] }>(
                apiGet(h, `/api/public/explore${query}`)
            );
            const find = (id: string) =>
                items.find((item) => item.studysetUUID === id);
            expect(find(SET_ID)!.credits).toEqual([BIOLOGY]);
            if (!query) expect(find(OTHER_ID)).not.toHaveProperty('credits');
        }

        const saver = await signUp(h);
        const copy = await okJson<{ studyset: StudysetJson }>(
            post(h, '/copy-public-studyset', {
                cookie: saver.cookie,
                body: { studysetUUID: SET_ID },
            })
        );
        expect(copy.studyset.credits).toEqual([BIOLOGY]);
    });

    test('the class view and the account download', async () => {
        const { h, cookie, create } = await setup();
        await okJson(create([BIOLOGY]));
        expect(
            toClassView(rowOf(h.db, SET_ID)!, { publish: false }).credits
        ).toEqual([BIOLOGY]);
        const download = await okJson<{ studysets: StudysetJson[] }>(
            apiRequest(h, '/api/users/download-user-data', {
                cookie,
                body: { includeStudysets: true },
            })
        );
        expect(download.studysets[0]!.credits).toEqual([BIOLOGY]);
    });
});
