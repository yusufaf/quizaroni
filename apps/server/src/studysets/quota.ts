import type { AccountLimitCode } from '@quizaroni/shared-types';
import { count, eq } from 'drizzle-orm';
import { studyset } from '../db/schema';
import type { FileStore } from '../files/store';
import type { Conn } from './store';
import type { FileCopy } from './updates';

/** 0 means no limit. */
export type AccountLimits = {
    storageBytes: number;
    maxSets: number;
    /** Sets on Explore; checked by publishStudyset. */
    maxPublishedSets: number;
};

export const NO_LIMITS: AccountLimits = {
    storageBytes: 0,
    maxSets: 0,
    maxPublishedSets: 0,
};

const MESSAGES: Record<AccountLimitCode, string> = {
    STORAGE_QUOTA: 'Not enough storage left',
    SET_LIMIT: 'Study set limit reached',
};

export class AccountLimitError extends Error {
    constructor(readonly code: AccountLimitCode) {
        super(MESSAGES[code]);
        this.name = 'AccountLimitError';
    }
}

// What an account uses is read from its rows and the disk each time, so there
// is no counter to drift. A write that adds nothing always passes, so an
// account already over a limit can still edit and delete.
export class AccountQuota {
    constructor(
        private readonly files: FileStore,
        private readonly limits: AccountLimits
    ) {}

    assertSets(conn: Conn, ownerId: string, adding: number): void {
        const max = this.limits.maxSets;
        if (max === 0 || adding <= 0) return;
        const row = conn
            .select({ sets: count() })
            .from(studyset)
            .where(eq(studyset.ownerId, ownerId))
            .get();
        if ((row?.sets ?? 0) + adding > max) {
            throw new AccountLimitError('SET_LIMIT');
        }
    }

    assertStorage(conn: Conn, ownerId: string, adding: number): void {
        const max = this.limits.storageBytes;
        if (max === 0 || adding <= 0) return;
        let used = adding;
        const sets = conn
            .select({ id: studyset.studysetUUID })
            .from(studyset)
            .where(eq(studyset.ownerId, ownerId))
            .all();
        for (const { id } of sets) used += this.files.studysetBytes(id);
        if (used > max) throw new AccountLimitError('STORAGE_QUOTA');
    }

    assertCopies(conn: Conn, ownerId: string, copies: FileCopy[]): void {
        if (this.limits.storageBytes === 0) return;
        let adding = 0;
        for (const { from } of copies) adding += this.files.fileBytes(from);
        this.assertStorage(conn, ownerId, adding);
    }
}
