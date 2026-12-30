import {
    isShareToken,
    MAX_STUDYSET_BYTES,
    readSetLanguages,
} from '@quizaroni/shared-types';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset, userProfile } from '../db/schema';
import { fileInfoOf, sharedFileName } from '../files/file-info';
import { publicCardFiles } from '../public/views';
import { isPlainObject } from '../users/metadata';
import { readAccess, type ReadRules } from './access';
import { isListed } from './gate';
import type { AccountQuota } from './quota';
import { sharedRow } from './share-link';
import {
    type Row,
    type StudysetView,
    StudysetTooLargeError,
    toView,
    viewBytes,
} from './store';
import {
    DEFAULT_STUDYSET_METADATA,
    type FileCopy,
    planCardFileCopies,
} from './updates';

const str = (value: unknown) => (typeof value === 'string' ? value : '');

// A saved copy of a set someone else shares keeps only what the public page
// shows: titles, terms, definitions, their languages and the shown images.
export function buildPublicCopy(
    source: Row,
    o: {
        newUUID: string;
        now: Date;
        ownerId: string;
        username: string | null;
        newId?: () => string;
    }
): Row {
    const newId = o.newId ?? (() => crypto.randomUUID());
    return {
        studysetUUID: o.newUUID,
        ownerId: o.ownerId,
        username: o.username,
        title: source.title,
        description: source.description,
        favorited: false,
        cards: source.cards.filter(isPlainObject).map((card) => ({
            cardUUID: newId(),
            term: str(card.term),
            definition: str(card.definition),
            categories: [],
            important: false,
            notes: [],
            files: publicCardFiles(card, source.studysetUUID).map((file) => ({
                key: file.key,
                association: file.association,
                size: typeof file.size === 'number' ? file.size : 0,
                signedURL: '',
                name: sharedFileName(file),
                ...fileInfoOf(file),
            })),
        })),
        categories: [],
        labels: [],
        metadata: {
            ...structuredClone(DEFAULT_STUDYSET_METADATA),
            ...readSetLanguages(source.metadata),
        },
        lastViewed: o.now,
        createdAt: o.now,
        updatedAt: o.now,
        subject: null,
        isPublic: false,
        publishedAt: null,
        featuredAt: null,
        hiddenAt: null,
        shareToken: null,
        saveCount: 0,
        revision: 0,
        copiedFrom: source.studysetUUID,
        credits: structuredClone(source.credits),
    };
}

// Copies a listed set, one opened by its share link (`sourceRef` is then the
// link's token), or one shared with one of the caller's classes. A
// hidden set is never copied, even by its owner, so a takedown can't be
// undone by saving a copy. Only a listed source counts as a save. While
// publishing is off (QZ_PUBLISH) no set counts as listed or shared by link.
export function copyPublicStudyset(
    db: Db,
    saverId: string,
    sourceRef: string,
    o: ReadRules,
    now = new Date(),
    quota?: AccountQuota
):
    | { status: 'ok'; studyset: StudysetView; fileCopies: FileCopy[] }
    | { status: 'not_found' } {
    return db.transaction(
        (tx) => {
            const byLink = isShareToken(sourceRef);
            const source = byLink
                ? sharedRow(tx, sourceRef)
                : tx
                      .select()
                      .from(studyset)
                      .where(eq(studyset.studysetUUID, sourceRef))
                      .get();
            // Listed (the owner included, as before), or shared with one of
            // the saver's classes. An owner's private set isn't a public copy.
            const listed = !!source && o.publish && isListed(source);
            if (
                !source ||
                source.hiddenAt !== null ||
                !(
                    listed ||
                    (byLink
                        ? o.publish
                        : readAccess(tx, saverId, sourceRef, o) === 'class')
                )
            ) {
                return { status: 'not_found' as const };
            }
            quota?.assertSets(tx, saverId, 1);
            const username =
                tx
                    .select({ username: userProfile.username })
                    .from(userProfile)
                    .where(eq(userProfile.userId, saverId))
                    .get()?.username ?? null;
            const copy = buildPublicCopy(source, {
                newUUID: crypto.randomUUID(),
                now,
                ownerId: saverId,
                username,
            });
            const planned = planCardFileCopies(copy.cards, copy.studysetUUID);
            const row: Row = { ...copy, cards: planned.cards };
            if (viewBytes(row) > MAX_STUDYSET_BYTES) {
                throw new StudysetTooLargeError();
            }
            quota?.assertCopies(tx, saverId, planned.copies);
            tx.insert(studyset).values(row).run();
            // A save count, not an edit: updatedAt stays as it was.
            if (listed) {
                tx.update(studyset)
                    .set({ saveCount: sql`${studyset.saveCount} + 1` })
                    .where(eq(studyset.studysetUUID, source.studysetUUID))
                    .run();
            }
            return {
                status: 'ok' as const,
                studyset: toView(row),
                fileCopies: planned.copies,
            };
        },
        { behavior: 'immediate' }
    );
}
