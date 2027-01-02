import type { Database } from 'bun:sqlite';
import { isShareToken } from '@quizaroni/shared-types';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { activityRoutes } from './activity/routes';
import { adminRoutes } from './admin/routes';
import { type AiDeps, aiRoutes } from './ai/routes';
import { AUTH_BASE_PATH, type AuthHandle } from './auth/auth';
import { authRoutes } from './auth/routes';
import type { SocialProviderId } from './auth/provider-ids';
import type { OidcConfig } from './auth/social-config';
import { instanceRoutes } from './branding/routes';
import { classRoutes, type JoinLimits } from './classes/routes';
import { StreamHub } from './classes/stream-hub';
import type { Db } from './db';
import { sanitizeLogArg } from './db/errors';
import { DriveBackups } from './drive-backup/backups';
import { driveBackupRoutes } from './drive-backup/routes';
import { type FeedbackDeps, feedbackRoutes } from './feedback/routes';
import { fileRoutes } from './files/routes';
import { FileStore } from './files/store';
import { UploadRegistry } from './files/uploads';
import { apiRequestGuard } from './http/api-guard';
import { type ImageDeps, imageRoutes } from './images/routes';
import { TIMED_OUT, within } from './http/within';
import { type TextbookDeps, textbookRoutes } from './textbooks/routes';
import { TextbookSource } from './textbooks/source';
import type { Mailer } from './mail/mailer';
import { type ProfileSettings, profilesMode } from './profiles/access';
import { ownProfileRoutes } from './profiles/routes';
import { progressRoutes } from './progress/routes';
import { sitemapSets } from './public/explore';
import { publicRoutes } from './public/routes';
import { toPublicStudyset } from './public/views';
import { type ReportDeps, reportRoutes } from './reports/routes';
import {
    hiddenShell,
    rebrandShell,
    renderSetShell,
    robotsTxt,
    SITEMAP_MAX_URLS,
    sitemapXml,
    stripIdentityTags,
} from './seo/pages';
import {
    allBooks,
    renderLessonShell,
    renderTextbookShell,
    renderTextbooksShell,
} from './seo/textbook-pages';
import { setupRoutes } from './setup/routes';
import type { SetupGate } from './setup/setup';
import {
    AccountLimitError,
    type AccountLimits,
    AccountQuota,
    NO_LIMITS,
} from './studysets/quota';
import { studysetRoutes } from './studysets/routes';
import { sharedRow } from './studysets/share-link';
import { StudysetTooLargeError } from './studysets/store';
import { teacherRoutes } from './teachers/routes';
import { accountRemover } from './users/delete-account';
import { userRoutes } from './users/routes';
import type { WebAssets } from './web-assets';

export type AppDeps = {
    sqlite: Database;
    db: Db;
    web: WebAssets;
    version: string;
    setup: SetupGate;
    configuredPublicUrl?: string;
    auth: AuthHandle;
    trustProxy: boolean;
    files: FileStore;
    uploads?: UploadRegistry;
    /** Per-account storage quota and set cap; omitted means none. */
    limits?: AccountLimits;
    mailer: Mailer;
    /** Providers with a sign-in route; omitted means none. */
    social?: readonly SocialProviderId[];
    oidc?: Pick<OidcConfig, 'name' | 'allowSignUp'>;
    /** Omitted means AI chat is off. */
    ai?: AiDeps;
    /** Omitted means image search is off. */
    images?: ImageDeps;
    /** Omitted means open textbooks are off. */
    textbooks?: TextbookDeps;
    /** Omitted means Google Drive backup is off. */
    driveBackups?: DriveBackups;
    /** Omitted means feedback is off. */
    feedback?: FeedbackDeps;
    reports?: ReportDeps;
    /** Publishing to Explore (QZ_PUBLISH); omitted means off. While off, no set is listed anywhere; rows keep their state. */
    publish?: boolean;
    /** Who can have a public profile (QZ_PROFILES); omitted means nobody. */
    profiles?: ProfileSettings['setting'];
    /** Classrooms, still in development; omitted means off. */
    classes?: boolean;
    /** The class stream, still in development; needs classes. Omitted means off. */
    stream?: boolean;
    /** Class leaderboards, still in development; needs classes. Omitted means off. */
    leaderboards?: boolean;
    /** Fans out live stream updates; the caller keeps it to close streams on shutdown. */
    streamHub?: StreamHub;
    /** Tests only: the stream heartbeat interval. */
    streamHeartbeatMs?: number;
    /** Tests only: the class-join rate limits. */
    classJoinLimits?: JoinLimits;
    /** Tests only: the per-teacher limit on student-account uploads. */
    classBulkStudentLimits?: { windowMs: number; max: number };
    /** Tests only: the hourly limit on new publishes. */
    publishLimit?: { windowMs: number; max: number };
};

// Search engines give up on slow pages.
const PAGE_DEADLINE_MS = 1_000;

const REVALIDATE = 'public, max-age=0, must-revalidate';
const IMMUTABLE = 'public, max-age=31536000, immutable';

function setCacheHeaders(_path: string, c: Context): void {
    c.header(
        'Cache-Control',
        c.req.path.startsWith('/assets/') ? IMMUTABLE : REVALIDATE
    );
}

function isApiPath(path: string): boolean {
    return path === '/api' || path.startsWith('/api/');
}

// Until an admin exists, everything except /api/health and /setup leads to the
// wizard. API clients get JSON, since they can't follow a redirect to a page.
function setupGuard(gate: SetupGate): MiddlewareHandler {
    return async (c, next) => {
        if (c.req.path === '/setup' || gate.isComplete()) return next();
        c.header('Cache-Control', 'no-store');
        if (isApiPath(c.req.path)) {
            return c.json(
                { message: 'Setup required', setupUrl: '/setup' },
                503
            );
        }
        return c.redirect('/setup', 302);
    };
}

export function createApp({
    sqlite,
    db,
    web,
    version,
    setup,
    configuredPublicUrl,
    auth,
    trustProxy,
    files,
    uploads = new UploadRegistry(files),
    limits = NO_LIMITS,
    mailer,
    social,
    oidc,
    ai = { enabled: false },
    images = { enabled: false },
    textbooks = { enabled: false },
    driveBackups = new DriveBackups({
        db,
        mailer,
        publicUrl: () => auth().publicUrl,
    }),
    feedback = {},
    reports = {},
    publish = false,
    profiles: profilesSetting = 'off',
    classes = false,
    stream = false,
    leaderboards = false,
    streamHub = new StreamHub(),
    streamHeartbeatMs,
    classJoinLimits,
    classBulkStudentLimits,
    publishLimit,
}: AppDeps): Hono {
    const app = new Hono();
    const streamOn = classes && stream;
    const leaderboardsOn = classes && leaderboards;
    const quota = new AccountQuota(files, limits);
    // Read each time: the setup wizard sets the teacher policy.
    const profiles = () =>
        profilesMode(db, { setting: profilesSetting, publish, classes });

    app.get('/api/health', (c) => {
        try {
            sqlite.query('SELECT 1').get();
            return c.json({ status: 'ok', version });
        } catch {
            return c.json({ status: 'error', version }, 503);
        }
    });

    app.use('*', setupGuard(setup));

    app.route('/setup', setupRoutes({ db, gate: setup, configuredPublicUrl }));

    app.use(
        '/api/*',
        apiRequestGuard(() => auth().publicUrl)
    );

    app.route(
        AUTH_BASE_PATH,
        authRoutes({ db, auth, trustProxy, social, oidc })
    );

    app.route('/api/users', userRoutes({ db, auth, files }));

    app.route('/api/progress', progressRoutes({ db, auth }));

    app.route(
        '/api/studysets',
        studysetRoutes({
            db,
            auth,
            files,
            quota,
            classes,
            publish,
            maxPublishedSets: limits.maxPublishedSets,
            publishLimit,
        })
    );

    app.route(
        '/api/files',
        fileRoutes({ db, auth, files, uploads, quota, classes, publish })
    );

    app.route('/api/public', publicRoutes({ db, publish, profiles }));

    app.route('/api/public-profile', ownProfileRoutes({ db, auth, profiles }));

    app.route('/api/instance', instanceRoutes({ db }));

    app.route(
        '/api/admin',
        adminRoutes({
            db,
            auth,
            mailer,
            classes,
            removeAccount: accountRemover({
                db,
                files,
                onAccountDeleted: (userId) => driveBackups.cancel(userId),
            }),
            onBanned: (userId) => driveBackups.cancel(userId),
        })
    );

    // Mounted even while off: they answer 404, and the client-endpoints test
    // needs every route the web app calls to exist.
    app.route(
        '/api/teacher',
        teacherRoutes({
            db,
            auth,
            enabled: classes,
            stream: streamOn,
            leaderboards: leaderboardsOn,
        })
    );

    app.route(
        '/api/classes',
        classRoutes({
            db,
            auth,
            enabled: classes,
            publish,
            trustProxy,
            joinLimits: classJoinLimits,
            bulkStudentLimits: classBulkStudentLimits,
            streamEnabled: streamOn,
            streamHub,
            streamHeartbeatMs,
            leaderboardsEnabled: leaderboardsOn,
        })
    );

    app.route(
        '/api/activity',
        activityRoutes({ db, auth, enabled: leaderboardsOn })
    );

    app.route('/api/ai', aiRoutes({ db, auth, ...ai }));

    app.route(
        '/api/images',
        imageRoutes({
            db,
            auth,
            files,
            quota,
            version,
            mailer,
            notifyTo: reports.notifyTo,
            ...images,
        })
    );

    const textbookSource =
        textbooks.source ?? new TextbookSource({ fetch: textbooks.fetch });
    app.route(
        '/api/textbooks',
        textbookRoutes({
            auth,
            trustProxy,
            ...textbooks,
            source: textbookSource,
        })
    );

    app.route(
        '/api/drive-backup',
        driveBackupRoutes({ db, auth, backups: driveBackups })
    );

    app.route(
        '/api/feedback',
        feedbackRoutes({ db, auth, mailer, version, ...feedback })
    );

    app.route(
        '/api/reports',
        reportRoutes({ db, auth, mailer, publish, profiles, ...reports })
    );

    app.all('/api/*', (c) => c.json({ message: 'Not found' }, 404));

    const readShell = web.readShell;
    const sendShell = (
        c: Context,
        html: string,
        extraHeaders: Record<string, string> = {}
    ) =>
        c.body(html, 200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': REVALIDATE,
            ...extraHeaders,
        });
    // The shell names the hosted instance; every page names this one.
    const serveShell = async (c: Context) => {
        const html = await readShell();
        if (html === null) return c.text('Web app not built', 503);
        return sendShell(c, rebrandShell(html, auth().publicUrl));
    };

    app.get('/robots.txt', (c) =>
        c.body(robotsTxt(auth().publicUrl), 200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': REVALIDATE,
        })
    );

    // A crawler gets a page without the books rather than a slow one or an
    // error; the load goes on for the next request.
    const soon = <T>(load: Promise<T>): Promise<T | 'late'> =>
        within(load, PAGE_DEADLINE_MS).then(
            (result) => (result === TIMED_OUT ? 'late' : result),
            () => 'late'
        );

    app.get('/sitemap.xml', async (c) => {
        const list = textbooks.enabled
            ? await soon(textbookSource.index())
            : 'late';
        const courses =
            list === 'late'
                ? []
                : await Promise.all(
                      list.languageBooks.map(({ slug }) =>
                          soon(textbookSource.book(slug))
                      )
                  );
        const lessons = courses.flatMap((book) =>
            book && book !== 'late'
                ? book.chapters.map(
                      ({ number }) => `/textbooks/${book.slug}/${number}`
                  )
                : []
        );
        const paths =
            list === 'late'
                ? []
                : [
                      '/textbooks',
                      ...allBooks(list).map(({ slug }) => `/textbooks/${slug}`),
                      ...lessons,
                  ];
        // The home page takes one.
        const max = SITEMAP_MAX_URLS - 1 - paths.length;
        const sets = publish ? sitemapSets(db, max) : [];
        return c.body(sitemapXml(auth().publicUrl, sets, paths), 200, {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': REVALIDATE,
        });
    });

    app.get('/', serveShell);
    app.get('/index.html', serveShell);

    // React Router opens these with the slash too, but only the address without
    // it gets the page's own tags and noindex.
    for (const path of [
        '/textbooks/',
        '/textbooks/:slug/',
        '/textbooks/:slug/:chapter/',
        '/view/:studysetUUID/',
    ]) {
        app.get(path, (c) => {
            const url = new URL(c.req.url);
            return c.redirect(url.pathname.slice(0, -1) + url.search, 301);
        });
    }

    // Link previews for a listed set or a share link, and search snippets for
    // the listed one; anything else gets a noindex shell that says nothing
    // about the set.
    app.get('/view/:studysetUUID', async (c) => {
        const html = await readShell();
        if (html === null) return c.text('Web app not built', 503);
        const ref = c.req.param('studysetUUID');
        const row = publish ? sharedRow(db, ref) : undefined;
        const origin = auth().publicUrl;
        const page = renderSetShell(
            rebrandShell(html, origin),
            row ? toPublicStudyset(row, ref) : null,
            { origin, ref, noindex: isShareToken(ref) }
        );
        return sendShell(
            c,
            page.html,
            page.indexable ? {} : { 'X-Robots-Tag': 'noindex' }
        );
    });

    // The book list and each book's page can be found by search engines.
    const serveTextbookPage = async <T>(
        c: Context,
        load: () => Promise<T | undefined>,
        render: (html: string, data: T, origin: string) => string
    ) => {
        const shell = await readShell();
        if (shell === null) return c.text('Web app not built', 503);
        const origin = auth().publicUrl;
        const html = rebrandShell(shell, origin);
        const data = textbooks.enabled ? await soon(load()) : undefined;
        // Its canonical would call this page a copy of the home page.
        if (data === 'late') return sendShell(c, stripIdentityTags(html));
        return data === undefined
            ? sendShell(c, hiddenShell(html), { 'X-Robots-Tag': 'noindex' })
            : sendShell(c, render(html, data as T, origin));
    };
    app.get('/textbooks', (c) =>
        serveTextbookPage(c, () => textbookSource.index(), renderTextbooksShell)
    );
    app.get('/textbooks/:slug', (c) =>
        serveTextbookPage(
            c,
            () => textbookSource.book(c.req.param('slug')),
            renderTextbookShell
        )
    );

    // Only a language course's lessons.
    app.get('/textbooks/:slug/:chapter', async (c, next) => {
        const { slug, chapter } = c.req.param();
        const book = textbooks.enabled
            ? await soon(textbookSource.book(slug))
            : undefined;
        const shell = await readShell();
        if (!book || shell === null) return next();
        const origin = auth().publicUrl;
        const html = rebrandShell(shell, origin);
        if (book === 'late') {
            // Hiding a lesson could drop it from search results. If the list is
            // late too, this may be another book's chapter, which must stay
            // hidden.
            const list = await soon(textbookSource.index());
            const isLesson =
                list !== 'late' &&
                list.languageBooks.some((course) => course.slug === slug) &&
                /^\d+$/.test(chapter);
            return isLesson ? sendShell(c, stripIdentityTags(html)) : next();
        }
        const page = renderLessonShell(html, book, chapter, origin);
        return page ? sendShell(c, page) : next();
    });

    // Join links carry a class code, and a public set's study pages only
    // repeat its own page: keep both out of search results. A textbook's
    // chapters repeat its own glossary.
    for (const path of ['/join/*', '/study/*', '/textbooks/:slug/*']) {
        app.get(path, async (c) => {
            const html = await readShell();
            if (html === null) return c.text('Web app not built', 503);
            return sendShell(c, rebrandShell(html, auth().publicUrl), {
                'X-Robots-Tag': 'noindex',
            });
        });
    }

    // The same page whether or not the profile exists, and never in search
    // results. React Router ignores the letter case of an address.
    app.on('GET', ['/u/*', '/U/*'], async (c) => {
        const html = await readShell();
        if (html === null) return c.text('Web app not built', 503);
        return sendShell(c, hiddenShell(rebrandShell(html, auth().publicUrl)), {
            'X-Robots-Tag': 'noindex',
        });
    });

    app.use('*', web.serveStatic(setCacheHeaders));

    app.get('*', async (c) => {
        const lastSegment = c.req.path.slice(c.req.path.lastIndexOf('/') + 1);
        if (lastSegment.includes('.')) return c.notFound();
        return serveShell(c);
    });

    app.onError((err, c) => {
        // The one place a set over the size cap becomes a 413.
        if (err instanceof StudysetTooLargeError) {
            return c.json({ message: 'Study set too large' }, 413);
        }
        if (err instanceof AccountLimitError) {
            return c.json({ message: err.message, code: err.code }, 413);
        }
        console.error(sanitizeLogArg(err));
        if (isApiPath(c.req.path))
            return c.json({ message: 'Internal server error' }, 500);
        return c.text('Internal server error', 500);
    });

    return app;
}
