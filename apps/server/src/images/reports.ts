import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import type { Db } from '../db';
import { reportedImage } from '../db/schema';

const LIST_MAX = 200;

export type ImageReportState = 'reported' | 'hidden' | 'allowed';

export type ReportedImageView = {
    pageId: number;
    state: ImageReportState;
    reportedAt: string;
};

/**
 * Hides an image until an admin has looked at it. The first report wins: later
 * ones change nothing, so they can't undo an admin's decision.
 */
export function reportImage(
    db: Db,
    o: { pageId: number; reporterId: string },
    now = new Date()
): { created: boolean; state: ImageReportState } {
    const row = db
        .insert(reportedImage)
        .values({ ...o, state: 'reported', createdAt: now })
        .onConflictDoNothing()
        .returning({ pageId: reportedImage.pageId })
        .get();
    if (row) return { created: true, state: 'reported' };
    const existing = db
        .select({ state: reportedImage.state })
        .from(reportedImage)
        .where(eq(reportedImage.pageId, o.pageId))
        .get();
    return { created: false, state: existing?.state ?? 'reported' };
}

/** Which of these images a report or an admin has hidden. */
export function hiddenByReport(db: Db, pageIds: number[]): Set<number> {
    if (pageIds.length === 0) return new Set();
    const rows = db
        .select({ pageId: reportedImage.pageId })
        .from(reportedImage)
        .where(
            and(
                inArray(reportedImage.pageId, pageIds),
                ne(reportedImage.state, 'allowed')
            )
        )
        .all();
    return new Set(rows.map((row) => row.pageId));
}

/**
 * Images waiting for a decision, oldest first, then the latest decisions. Each
 * part has its own limit, so a flood of reports can't push out the oldest
 * waiting image or one just decided on.
 */
export function listReportedImages(db: Db): ReportedImageView[] {
    const waiting = db
        .select()
        .from(reportedImage)
        .where(eq(reportedImage.state, 'reported'))
        .orderBy(asc(reportedImage.createdAt), asc(reportedImage.pageId))
        .limit(LIST_MAX)
        .all();
    const decided = db
        .select()
        .from(reportedImage)
        .where(ne(reportedImage.state, 'reported'))
        .orderBy(desc(reportedImage.decidedAt), desc(reportedImage.pageId))
        .limit(LIST_MAX)
        .all();
    return [...waiting, ...decided].map(({ pageId, state, createdAt }) => ({
        pageId,
        state,
        reportedAt: createdAt.toISOString(),
    }));
}

/** False when nobody has reported the image. */
export function decideReportedImage(
    db: Db,
    pageId: number,
    state: 'hidden' | 'allowed',
    now = new Date()
): boolean {
    const row = db
        .update(reportedImage)
        .set({ state, decidedAt: now })
        .where(eq(reportedImage.pageId, pageId))
        .returning({ pageId: reportedImage.pageId })
        .get();
    return row !== undefined;
}
