import { isSubjectId, readSetLanguages } from '@quizaroni/shared-types';
import { fileInfoOf, sharedFileName } from '../files/file-info';
import { fileURL } from '../files/keys';
import { publicCardFiles } from '../public/views';
import { isPlainObject, type JsonObject } from '../users/metadata';
import { isListed } from './gate';
import type { Row, StudysetView } from './store';
import { DEFAULT_STUDYSET_METADATA } from './updates';

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

function classCard(card: JsonObject, studysetUUID: string): JsonObject {
    return {
        cardUUID: textOf(card.cardUUID),
        term: textOf(card.term),
        definition: textOf(card.definition),
        categories: Array.isArray(card.categories)
            ? card.categories.filter((c): c is string => typeof c === 'string')
            : [],
        important: false,
        notes: [],
        files: publicCardFiles(card, studysetUUID).map((file) => ({
            key: file.key,
            association: file.association,
            size: typeof file.size === 'number' ? file.size : 0,
            name: sharedFileName(file),
            signedURL: fileURL(file.key),
            ...fileInfoOf(file),
        })),
        ...(typeof card.backgroundColor === 'string' && {
            backgroundColor: card.backgroundColor,
        }),
        ...(typeof card.textColor === 'string' && {
            textColor: card.textColor,
        }),
    };
}

// What a class member sees of a teacher's set. Built field by field from an
// allowlist, never spread, so the teacher's notes, labels, favorite, file
// names and settings beyond the defaults stay with the teacher. While
// publishing is off (QZ_PUBLISH) no set reads as publicly viewable.
export function toClassView(row: Row, o: { publish: boolean }): StudysetView {
    const stored = { ...DEFAULT_STUDYSET_METADATA, ...row.metadata };
    const metadata: JsonObject = {};
    for (const key of Object.keys(DEFAULT_STUDYSET_METADATA)) {
        metadata[key] = stored[key];
    }
    Object.assign(metadata, readSetLanguages(row.metadata));
    metadata.publiclyViewable = o.publish && isListed(row);
    return {
        studysetUUID: row.studysetUUID,
        userUUID: row.ownerId,
        username: row.username,
        title: row.title,
        description: row.description,
        favorited: false,
        cards: row.cards
            .filter(isPlainObject)
            .map((card) => classCard(card, row.studysetUUID)),
        categories: row.categories,
        labels: [],
        metadata,
        lastViewed: row.updatedAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        ...(isSubjectId(row.subject) && { subject: row.subject }),
        ...(row.publishedAt && { publishedAt: row.publishedAt.toISOString() }),
        ...(row.credits && { credits: row.credits }),
    };
}
