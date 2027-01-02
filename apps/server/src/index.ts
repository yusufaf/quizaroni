import type { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import pkg from '../package.json';
import { createApp } from './app';
import { AgeCheck } from './auth/age-check';
import { createAuth, lazyAuth, scrubAuthEnv } from './auth/auth';
import { StreamHub } from './classes/stream-hub';
import {
    describeSocial,
    parseSocialConfig,
    type SocialConfig,
    socialProviderIds,
    socialUrlWarning,
} from './auth/social-config';
import {
    type ConfigDefaults,
    ConfigError,
    cookieWarning,
    hasAdminEnv,
    loadConfig,
    parseAdminBootstrap,
    resolvePublicUrl,
    type ServerConfig,
    urlHost,
    USAGE,
} from './config';
import {
    acquireDataDirLock,
    type DataDirLock,
    DataDirLockedError,
} from './data-dir-lock';
import {
    closeDatabase,
    DatabaseStateError,
    type Db,
    openDatabase,
} from './db';
import { CALLBACK_PATH, DriveBackups } from './drive-backup/backups';
import { driveBackupClient } from './drive-backup/config';
import { embeddedBundle } from './embedded';
import { runCleanPhotos } from './files/clean-photos';
import { FileStore } from './files/store';
import { runHealthcheck } from './healthcheck';
import { runClaimLinks } from './import/claim-links';
import { runImport } from './import/cli';
import {
    binaryDataDir,
    canOpenBrowser,
    exitOnStartupError,
    openBrowser,
} from './launcher';
import {
    bindServer,
    portFallbackAllowed,
    storedPublicUrlFor,
    storedUrlFollowsPort,
} from './listen';
import {
    describeSmtp,
    parseFeedbackEmail,
    parseReportNotifyEmail,
    parseSignupNotifyEmail,
    parseSmtpConfig,
    type SmtpConfig,
} from './mail/config';
import { Mailer } from './mail/mailer';
import { createSignupNotifier } from './mail/signup-notice';
import { smtpTransport } from './mail/smtp';
import { isModerationCommand, runModeration } from './moderation/cli';
import { profilesMode, profilesWarning } from './profiles/access';
import { ensureAuthSecret, getSetting, SETTING } from './settings';
import {
    bootstrapAdmin,
    clearSetupToken,
    describeDbError,
    isSetupComplete,
    issueSetupToken,
    SETUP_TOKEN_FILENAME,
    SetupGate,
} from './setup/setup';
import { diskWebAssets, embeddedWebAssets } from './web-assets';

const SHUTDOWN_GRACE_MS = 5000;

const argv = Bun.argv.slice(2);

if (argv[0] === 'healthcheck') {
    process.exit(
        await runHealthcheck(argv.slice(1), process.env, process.cwd())
    );
}

const bundle = embeddedBundle();
const defaults: ConfigDefaults | undefined = bundle
    ? {
          dataDir: binaryDataDir({
              execPath: process.execPath,
              platform: process.platform,
              env: process.env,
              home: homedir(),
              exists: existsSync,
          }),
          webDir: undefined,
          openBrowser: true,
      }
    : undefined;

if (argv[0] === 'import') {
    process.exit(
        await runImport(argv.slice(1), process.env, process.cwd(), {
            defaults,
            migrations: bundle?.migrations,
        })
    );
}

if (argv[0] === 'clean-photos') {
    process.exit(
        await runCleanPhotos(argv.slice(1), process.env, process.cwd(), {
            defaults,
        })
    );
}

if (argv[0] === 'claim-links') {
    process.exit(
        runClaimLinks(argv.slice(1), process.env, process.cwd(), {
            defaults,
            migrations: bundle?.migrations,
        })
    );
}

if (isModerationCommand(argv[0])) {
    process.exit(
        runModeration(argv[0], argv.slice(1), process.env, process.cwd(), {
            defaults,
            migrations: bundle?.migrations,
        })
    );
}

if (argv.includes('--help')) {
    console.log(USAGE);
    process.exit(0);
}

// Undone before a startup error waits for Enter, so a second launch isn't locked out.
const startupCleanup: (() => void)[] = [];
function failStartup(message: string): never {
    for (const undo of startupCleanup.toReversed()) {
        try {
            undo();
        } catch {}
    }
    return exitOnStartupError(message);
}
const onStartupCrash = (err: unknown) =>
    failStartup(
        err instanceof Error ? (err.stack ?? err.message) : String(err)
    );
process.on('uncaughtException', onStartupCrash);

let config: ServerConfig;
let smtp: SmtpConfig | undefined;
let social: SocialConfig;
let driveClient: ReturnType<typeof driveBackupClient>;
let signupNotifyTo: string | undefined;
let feedbackTo: string | undefined;
let reportNotifyTo: string | undefined;
try {
    config = loadConfig(argv, process.env, process.cwd(), defaults);
    smtp = parseSmtpConfig(process.env);
    social = parseSocialConfig(process.env, config.minAge);
    driveClient = driveBackupClient(config.driveBackup, social);
    signupNotifyTo = parseSignupNotifyEmail(process.env, smtp);
    feedbackTo = parseFeedbackEmail(process.env, smtp);
    reportNotifyTo = parseReportNotifyEmail(process.env, smtp);
} catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    failStartup(`${err.message}\n${USAGE}`);
}

// Module-level so the handle stays reachable: a collected handle drops the lock.
let dataDirLock: DataDirLock;
try {
    dataDirLock = acquireDataDirLock(config.dataDir);
} catch (err) {
    failStartup(
        err instanceof DataDirLockedError
            ? err.message
            : `Could not lock ${config.dataDir}: ${(err as Error).message}`
    );
}
startupCleanup.push(() => dataDirLock.release());

let sqlite: Database;
let db: Db;
try {
    ({ sqlite, db } = openDatabase(config.dataDir, bundle?.migrations));
} catch (err) {
    failStartup(
        err instanceof DatabaseStateError
            ? err.message
            : `Could not open the database in ${config.dataDir}: ${(err as Error).message}`
    );
}
startupCleanup.push(() => closeDatabase(sqlite));

// The admin env is read only while setup is incomplete, so a stale or
// half-removed QZ_ADMIN_* on a set-up server never stops it from starting.
if (isSetupComplete(db)) {
    if (hasAdminEnv(process.env)) {
        console.log('Setup is already complete; ignoring QZ_ADMIN_* settings.');
    }
} else {
    let admin: ReturnType<typeof parseAdminBootstrap>;
    try {
        admin = parseAdminBootstrap(process.env);
    } catch (err) {
        if (!(err instanceof ConfigError)) throw err;
        failStartup(`${err.message}\n${USAGE}`);
    }
    if (admin) {
        try {
            const status = await bootstrapAdmin(db, admin, config.publicUrl);
            const messages = {
                created: `Created instance admin ${admin.email} from QZ_ADMIN_EMAIL.`,
                marked_complete:
                    'An instance admin already exists, so setup is now marked complete. QZ_ADMIN_EMAIL and QZ_ADMIN_PASSWORD were not used; missing instance settings were taken from QZ_* settings.',
                already_set_up:
                    'Setup was completed elsewhere; ignoring QZ_ADMIN_* settings.',
            };
            console.log(messages[status]);
        } catch (err) {
            failStartup(
                `Could not create the instance admin: ${describeDbError(err)}`
            );
        }
    }
}

let setupToken: string | undefined;
if (isSetupComplete(db)) {
    clearSetupToken(config.dataDir);
} else {
    setupToken = issueSetupToken(config.dataDir);
}
const profileSettings = {
    setting: config.profiles,
    publish: config.publish,
    classes: config.classes,
};
const reportProfiles = () => {
    const mode = profilesMode(db, profileSettings);
    const problem = profilesWarning(db, profileSettings);
    if (problem) console.warn(problem);
    else if (mode !== 'off') {
        console.log(
            `Public profiles are on for ${mode} (QZ_PROFILES): still in development.`
        );
    }
};
const setup = new SetupGate(db, setupToken, () => {
    clearSetupToken(config.dataDir);
    // The wizard just set the teacher policy, which the setting can depend on.
    reportProfiles();
});

const mailer = new Mailer(db, smtp ? smtpTransport(smtp) : undefined);

const authSecret = ensureAuthSecret(db);
for (const name of scrubAuthEnv(process.env)) {
    console.warn(
        `Ignoring ${name}: Quizaroni trusts only its public URL (QZ_PUBLIC_URL).`
    );
}

const ageCheck = new AgeCheck({
    minAge: config.minAge,
    secret: authSecret,
    insecureCookies: config.insecureCookies,
});

const files = new FileStore(config.dataDir);
files.resetStaging();

let server: ReturnType<typeof Bun.serve>;

const autoPort = portFallbackAllowed({
    portExplicit: config.portExplicit,
    opensBrowser:
        config.openBrowser && canOpenBrowser(process.platform, process.env),
    socialConfigured: socialProviderIds(social).length > 0,
    configuredPublicUrl: config.publicUrl,
    storedPublicUrl: getSetting(db, SETTING.publicUrl),
    basePort: config.port,
});
const followsPort = storedUrlFollowsPort({
    autoPort,
    standalone: bundle !== undefined,
    portExplicit: config.portExplicit,
});
const storedPublicUrl = () =>
    storedPublicUrlFor(
        getSetting(db, SETTING.publicUrl),
        followsPort,
        config.port,
        server.port ?? config.port
    );

// Built on the first /api request that needs it: by then the port is bound and
// setup (which may set the public URL) is complete.
const auth = lazyAuth(() => {
    const authPublicUrl = resolvePublicUrl({
        configured: config.publicUrl,
        stored: storedPublicUrl(),
        host: config.host,
        port: server.port ?? config.port,
    });
    return {
        publicUrl: authPublicUrl,
        ageCheck,
        auth: createAuth({
            db,
            publicUrl: authPublicUrl,
            secret: authSecret,
            insecureCookies: config.insecureCookies,
            mailer,
            files,
            social,
            ageCheck,
            onPasswordChanged: (userId) => driveBackups.suspend(userId),
            onAccountDeleted: (userId) => driveBackups.cancel(userId),
            onSignUp: signupNotifyTo
                ? createSignupNotifier({
                      mailer,
                      to: signupNotifyTo,
                      publicUrl: authPublicUrl,
                      db,
                  })
                : undefined,
        }),
    };
});

const driveBackups = new DriveBackups({
    db,
    mailer,
    publicUrl: () => auth().publicUrl,
    google: driveClient,
});

const streamHub = new StreamHub();
const app = createApp({
    sqlite,
    db,
    files,
    web:
        config.webDir === undefined && bundle
            ? embeddedWebAssets(bundle.webFiles)
            : diskWebAssets(config.webDir ?? '.'),
    version: pkg.version,
    setup,
    configuredPublicUrl: config.publicUrl,
    auth,
    trustProxy: config.trustProxy,
    mailer,
    social: socialProviderIds(social),
    oidc: social.oidc,
    ai: { enabled: config.aiChat },
    images: { enabled: config.imageSearch },
    textbooks: { enabled: config.textbooks },
    driveBackups,
    feedback: { to: feedbackTo },
    reports: { notifyTo: reportNotifyTo },
    limits: {
        storageBytes: config.storageQuotaBytes,
        maxSets: config.maxSets,
        maxPublishedSets: config.maxPublishedSets,
    },
    publish: config.publish,
    profiles: config.profiles,
    classes: config.classes,
    stream: config.stream,
    leaderboards: config.leaderboards,
    streamHub,
});

try {
    const bound = bindServer({
        host: config.host,
        port: config.port,
        autoPort,
        serve: (port) =>
            Bun.serve({ hostname: config.host, port, fetch: app.fetch }),
    });
    server = bound.server;
    if (bound.notice) console.log(bound.notice);
} catch (err) {
    failStartup((err as Error).message);
}

const publicUrl = resolvePublicUrl({
    configured: config.publicUrl,
    stored: storedPublicUrl(),
    host: config.host,
    port: server.port ?? config.port,
});

console.log(
    `Quizaroni server v${pkg.version} listening on http://${urlHost(config.host)}:${server.port} (public URL ${publicUrl})`
);
process.off('uncaughtException', onStartupCrash);
console.log(`Data directory: ${config.dataDir}`);
console.log(describeSmtp(smtp));
console.log(describeSocial(social, config.publicUrl));
if (ageCheck.on) {
    console.log(
        `Sign-up asks for birth month and year: minimum age ${config.minAge} (QZ_MIN_AGE).`
    );
}
if (signupNotifyTo) {
    console.log('New sign-up notices are on (QZ_SIGNUP_NOTIFY_EMAIL).');
}
if (feedbackTo) {
    console.log('Feedback from users is on (QZ_FEEDBACK_EMAIL).');
}
if (reportNotifyTo) {
    console.log('Report notices are on (QZ_REPORT_NOTIFY_EMAIL).');
}
if (smtp) void mailer.verify();
console.log(
    config.aiChat
        ? 'AI chat is on: users can chat with their own provider key (QZ_AI_CHAT).'
        : 'AI chat is off (QZ_AI_CHAT=false).'
);
if (config.imageSearch) {
    console.log(
        'Image search is on (QZ_IMAGE_SEARCH): searches go to Wikimedia Commons.'
    );
}
if (config.textbooks) {
    console.log(
        'Open textbooks are on (QZ_TEXTBOOKS): book data comes from textbooks.quizaroni.com.'
    );
}
if (driveBackups.enabled) {
    console.log(
        `Google Drive backup is on (QZ_DRIVE_BACKUP). Redirect URI to register: ${publicUrl}${CALLBACK_PATH}`
    );
    driveBackups.start();
}
console.log(
    config.publish
        ? 'Publishing to Explore is on (QZ_PUBLISH).'
        : 'Publishing to Explore is off (QZ_PUBLISH=false): published sets stay hidden until it is on again.'
);
if (setup.isComplete()) reportProfiles();
const quotaText =
    config.storageQuotaBytes === 0
        ? 'no storage limit'
        : `${config.storageQuotaBytes / 1_000_000} MB of card images and audio`;
const setCapText =
    config.maxSets === 0 ? 'no set limit' : `${config.maxSets} study sets`;
const publishedCapText =
    config.maxPublishedSets === 0
        ? 'no limit on published sets'
        : `${config.maxPublishedSets} published sets`;
console.log(
    `Limits per account: ${quotaText} (QZ_STORAGE_QUOTA_MB), ${setCapText} (QZ_MAX_SETS), ${publishedCapText} (QZ_MAX_PUBLISHED_SETS).`
);
if (config.classes) {
    console.log('Classrooms are on (QZ_CLASSES): still in development.');
    if (config.stream) {
        console.log('Class stream is on (QZ_STREAM): still in development.');
    }
    if (config.leaderboards) {
        console.log(
            'Class leaderboards are on (QZ_LEADERBOARDS): still in development.'
        );
    }
} else {
    if (config.stream) {
        console.warn(
            'QZ_STREAM is on but classrooms are off (QZ_CLASSES), so the class stream stays off.'
        );
    }
    if (config.leaderboards) {
        console.warn(
            'QZ_LEADERBOARDS is on but classrooms are off (QZ_CLASSES), so leaderboards stay off.'
        );
    }
}
const warning = cookieWarning(publicUrl, config.insecureCookies);
if (warning) console.warn(warning);
const socialWarning = socialUrlWarning(social, publicUrl);
if (socialWarning) console.warn(socialWarning);
if (config.trustProxy) {
    console.log('Trusting X-Forwarded-For from one reverse proxy.');
}
if (
    config.webDir !== undefined &&
    !existsSync(join(config.webDir, 'index.html'))
) {
    console.warn(
        `No web app found in ${config.webDir}; pages will return 503 until it is built (pnpm build:web) or --web-dir points at it.`
    );
}
if (setupToken) {
    console.log(
        `Setup required: open ${publicUrl}/setup and enter setup token: ${setupToken}`
    );
    console.log(
        `The token is also in ${join(config.dataDir, SETUP_TOKEN_FILENAME)} and changes on every restart until setup is done.`
    );
}
if (config.openBrowser) openBrowser(publicUrl);

let stopping = false;

async function shutdown(): Promise<void> {
    if (stopping) return;
    stopping = true;
    let exitCode = 0;
    try {
        // Open streams would otherwise hold server.stop() for the whole grace.
        streamHub.closeAll();
        await Promise.race([
            Promise.all([
                server.stop(),
                driveBackups.stop().then(() => mailer.flush()),
            ]),
            Bun.sleep(SHUTDOWN_GRACE_MS),
        ]);
        void server.stop(true);
        closeDatabase(sqlite);
        dataDirLock.release();
    } catch (err) {
        console.error('Shutdown failed:', err);
        exitCode = 1;
    }
    process.exit(exitCode);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
