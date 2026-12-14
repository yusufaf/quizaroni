import {
    type ClassRole,
    STREAM_PAGE_SIZE,
    type StreamPolicy,
    type StreamPostKind,
} from '@quizaroni/shared-types';
import {
    and,
    asc,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    isNull,
    lt,
    type SQL,
    sql,
} from 'drizzle-orm';
import type { Db } from '../db';
import { classroom, classroomMember, classroomPost, user } from '../db/schema';
import { canManage, memberRole } from './classes';

type Reader = Pick<Db, 'select'>;

export type StreamCommentView = {
    id: number;
    authorId: string;
    authorName: string;
    // The author's role in the class now; null once they have left it.
    authorRole: ClassRole | null;
    body: string;
    createdAt: string;
};

export type StreamPostView = StreamCommentView & {
    kind: 'announcement' | 'post';
    pinnedAt: string | null;
    comments: StreamCommentView[];
};

export type ClassStreamView = {
    policy: StreamPolicy;
    canPost: boolean;
    canComment: boolean;
    canModerate: boolean;
    // Only on the first page, newest pin first.
    pinned: StreamPostView[];
    // Unpinned top-level posts, newest first.
    posts: StreamPostView[];
    // The smallest id on this page when older posts exist.
    nextBefore: number | null;
    // The class's newest post or comment id, 0 if none: where a live
    // connection picks up.
    cursor: number;
};

// A post or comment as the live stream sends it.
export type StreamPostEvent = {
    id: number;
    postId: number;
    kind: StreamPostKind;
    authorId: string;
    authorName: string;
};

export function streamPermissions(
    role: ClassRole,
    policy: StreamPolicy,
    archived: boolean
): { canPost: boolean; canComment: boolean } {
    if (archived) return { canPost: false, canComment: false };
    if (canManage(role)) return { canPost: true, canComment: true };
    return {
        canPost: policy === 'all',
        canComment: policy !== 'teacher_only',
    };
}

type PostRow = {
    id: number;
    parentId: number | null;
    authorId: string;
    authorName: string;
    authorRole: ClassRole | null;
    kind: StreamPostKind;
    body: string;
    pinnedAt: Date | null;
    createdAt: Date;
};

function selectRows(db: Reader, classId: string, where: SQL | undefined) {
    return db
        .select({
            id: classroomPost.id,
            parentId: classroomPost.parentId,
            authorId: classroomPost.authorId,
            authorName: user.name,
            authorRole: classroomMember.role,
            kind: classroomPost.kind,
            body: classroomPost.body,
            pinnedAt: classroomPost.pinnedAt,
            createdAt: classroomPost.createdAt,
        })
        .from(classroomPost)
        .innerJoin(user, eq(user.id, classroomPost.authorId))
        .leftJoin(
            classroomMember,
            and(
                eq(classroomMember.classroomId, classroomPost.classroomId),
                eq(classroomMember.userId, classroomPost.authorId)
            )
        )
        .where(and(eq(classroomPost.classroomId, classId), where));
}

function toComment(row: PostRow): StreamCommentView {
    return {
        id: row.id,
        authorId: row.authorId,
        authorName: row.authorName,
        authorRole: row.authorRole,
        body: row.body,
        createdAt: row.createdAt.toISOString(),
    };
}

function toPost(row: PostRow, comments: StreamCommentView[]): StreamPostView {
    return {
        ...toComment(row),
        kind: row.kind === 'announcement' ? 'announcement' : 'post',
        pinnedAt: row.pinnedAt?.toISOString() ?? null,
        comments,
    };
}

export function latestStreamId(db: Reader, classId: string): number {
    const row = db
        .select({ id: sql<number | null>`max(${classroomPost.id})` })
        .from(classroomPost)
        .where(eq(classroomPost.classroomId, classId))
        .get();
    return row?.id ?? 0;
}

// Null when the user isn't a member of the class.
export function getClassStream(
    db: Reader,
    classId: string,
    userId: string,
    options: { before?: number } = {}
): ClassStreamView | null {
    const cls = db
        .select({
            policy: classroom.postPolicy,
            archivedAt: classroom.archivedAt,
        })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get();
    if (!cls) return null;
    const role = memberRole(db, classId, userId);
    if (role === null) return null;
    const { before } = options;
    const pinnedRows =
        before === undefined
            ? selectRows(
                  db,
                  classId,
                  and(
                      isNull(classroomPost.parentId),
                      isNotNull(classroomPost.pinnedAt)
                  )
              )
                  .orderBy(desc(classroomPost.pinnedAt), desc(classroomPost.id))
                  .all()
            : [];
    const pageRows = selectRows(
        db,
        classId,
        and(
            isNull(classroomPost.parentId),
            isNull(classroomPost.pinnedAt),
            before === undefined ? undefined : lt(classroomPost.id, before)
        )
    )
        .orderBy(desc(classroomPost.id))
        .limit(STREAM_PAGE_SIZE + 1)
        .all();
    const hasMore = pageRows.length > STREAM_PAGE_SIZE;
    const page = pageRows.slice(0, STREAM_PAGE_SIZE);
    const ids = [...pinnedRows, ...page].map((row) => row.id);
    const commentsByPost = new Map<number, StreamCommentView[]>();
    if (ids.length > 0) {
        const commentRows = selectRows(
            db,
            classId,
            inArray(classroomPost.parentId, ids)
        )
            .orderBy(asc(classroomPost.id))
            .all();
        for (const row of commentRows) {
            const list = commentsByPost.get(row.parentId!) ?? [];
            list.push(toComment(row));
            commentsByPost.set(row.parentId!, list);
        }
    }
    const view = (row: PostRow) =>
        toPost(row, commentsByPost.get(row.id) ?? []);
    const permissions = streamPermissions(
        role,
        cls.policy,
        cls.archivedAt !== null
    );
    return {
        policy: cls.policy,
        ...permissions,
        canModerate: canManage(role),
        pinned: pinnedRows.map(view),
        posts: page.map(view),
        nextBefore: hasMore ? page[page.length - 1]!.id : null,
        cursor: latestStreamId(db, classId),
    };
}

type Access =
    | { role: ClassRole; policy: StreamPolicy; archived: boolean }
    | 'not_member';

// Read inside the write's transaction, so a policy change applies to the
// very next write.
function access(db: Reader, classId: string, userId: string): Access {
    const cls = db
        .select({
            policy: classroom.postPolicy,
            archivedAt: classroom.archivedAt,
        })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get();
    if (!cls) return 'not_member';
    const role = memberRole(db, classId, userId);
    if (role === null) return 'not_member';
    return { role, policy: cls.policy, archived: cls.archivedAt !== null };
}

function authorName(db: Reader, userId: string): string {
    return (
        db
            .select({ name: user.name })
            .from(user)
            .where(eq(user.id, userId))
            .get()?.name ?? ''
    );
}

// The body arrives trimmed and length-checked by the route.
export function createStreamPost(
    db: Db,
    classId: string,
    userId: string,
    body: string,
    now = new Date()
):
    | { post: StreamPostView; event: StreamPostEvent }
    | 'not_member'
    | 'forbidden'
    | 'archived' {
    return db.transaction(
        (tx) => {
            const a = access(tx, classId, userId);
            if (a === 'not_member') return a;
            if (a.archived) return 'archived';
            if (!streamPermissions(a.role, a.policy, false).canPost) {
                return 'forbidden';
            }
            const kind = canManage(a.role) ? 'announcement' : 'post';
            const { id } = tx
                .insert(classroomPost)
                .values({
                    classroomId: classId,
                    authorId: userId,
                    kind,
                    body,
                    createdAt: now,
                })
                .returning({ id: classroomPost.id })
                .get();
            const name = authorName(tx, userId);
            return {
                post: {
                    id,
                    authorId: userId,
                    authorName: name,
                    authorRole: a.role,
                    body,
                    createdAt: now.toISOString(),
                    kind,
                    pinnedAt: null,
                    comments: [],
                },
                event: {
                    id,
                    postId: id,
                    kind,
                    authorId: userId,
                    authorName: name,
                },
            };
        },
        { behavior: 'immediate' }
    );
}

export function createStreamComment(
    db: Db,
    classId: string,
    userId: string,
    postId: number,
    body: string,
    now = new Date()
):
    | { comment: StreamCommentView; event: StreamPostEvent }
    | 'not_member'
    | 'no_target'
    | 'forbidden'
    | 'archived' {
    return db.transaction(
        (tx) => {
            const a = access(tx, classId, userId);
            if (a === 'not_member') return a;
            if (a.archived) return 'archived';
            if (!streamPermissions(a.role, a.policy, false).canComment) {
                return 'forbidden';
            }
            const target = topLevelPost(tx, classId, postId);
            if (!target) return 'no_target';
            const { id } = tx
                .insert(classroomPost)
                .values({
                    classroomId: classId,
                    parentId: postId,
                    authorId: userId,
                    kind: 'comment',
                    body,
                    createdAt: now,
                })
                .returning({ id: classroomPost.id })
                .get();
            const name = authorName(tx, userId);
            return {
                comment: {
                    id,
                    authorId: userId,
                    authorName: name,
                    authorRole: a.role,
                    body,
                    createdAt: now.toISOString(),
                },
                event: {
                    id,
                    postId,
                    kind: 'comment',
                    authorId: userId,
                    authorName: name,
                },
            };
        },
        { behavior: 'immediate' }
    );
}

function topLevelPost(db: Reader, classId: string, postId: number) {
    return db
        .select({ kind: classroomPost.kind, pinnedAt: classroomPost.pinnedAt })
        .from(classroomPost)
        .where(
            and(
                eq(classroomPost.id, postId),
                eq(classroomPost.classroomId, classId),
                isNull(classroomPost.parentId)
            )
        )
        .get();
}

export function setStreamPin(
    db: Db,
    classId: string,
    userId: string,
    postId: number,
    pinned: boolean,
    now = new Date()
): 'ok' | 'not_member' | 'forbidden' | 'no_target' | 'not_announcement' {
    return db.transaction(
        (tx) => {
            const a = access(tx, classId, userId);
            if (a === 'not_member') return a;
            if (!canManage(a.role)) return 'forbidden';
            const target = topLevelPost(tx, classId, postId);
            if (!target) return 'no_target';
            if (target.kind !== 'announcement') return 'not_announcement';
            // Pinning again keeps the first pin's time, so a retry or a
            // stale page can't reorder the pinned list.
            if (pinned && target.pinnedAt !== null) return 'ok';
            tx.update(classroomPost)
                .set({ pinnedAt: pinned ? now : null })
                .where(eq(classroomPost.id, postId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

export function setStreamPolicy(
    db: Db,
    classId: string,
    userId: string,
    policy: StreamPolicy
): 'ok' | 'not_member' | 'forbidden' {
    return db.transaction(
        (tx) => {
            const a = access(tx, classId, userId);
            if (a === 'not_member') return a;
            if (!canManage(a.role)) return 'forbidden';
            tx.update(classroom)
                .set({ postPolicy: policy })
                .where(eq(classroom.id, classId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// Posts and comments after a seen id, oldest first: what a reconnecting
// client missed.
export function readStreamEventsAfter(
    db: Reader,
    classId: string,
    afterId: number,
    limit: number
): StreamPostEvent[] {
    return db
        .select({
            id: classroomPost.id,
            parentId: classroomPost.parentId,
            kind: classroomPost.kind,
            authorId: classroomPost.authorId,
            authorName: user.name,
        })
        .from(classroomPost)
        .innerJoin(user, eq(user.id, classroomPost.authorId))
        .where(
            and(
                eq(classroomPost.classroomId, classId),
                gt(classroomPost.id, afterId)
            )
        )
        .orderBy(asc(classroomPost.id))
        .limit(limit)
        .all()
        .map((row) => ({
            id: row.id,
            postId: row.parentId ?? row.id,
            kind: row.kind,
            authorId: row.authorId,
            authorName: row.authorName,
        }));
}
