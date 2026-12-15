import { dlopen, FFIType } from 'bun:ffi';
import { posix, win32 } from 'node:path';

type Env = Record<string, string | undefined>;

export const PORTABLE_DATA_DIRNAME = 'quizaroni-data';

/** Per-user data folder; LOCALAPPDATA rather than roaming APPDATA so the DB isn't synced. */
export function appDataDir(
    platform: NodeJS.Platform,
    env: Env,
    home: string
): string {
    if (platform === 'win32') {
        return win32.join(
            env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local'),
            'Quizaroni'
        );
    }
    if (platform === 'darwin') {
        return posix.join(home, 'Library', 'Application Support', 'Quizaroni');
    }
    const xdg = env.XDG_DATA_HOME;
    return posix.join(
        xdg && posix.isAbsolute(xdg)
            ? xdg
            : posix.join(home, '.local', 'share'),
        'quizaroni'
    );
}

/** A quizaroni-data folder next to the binary makes it portable; otherwise use app data. */
export function binaryDataDir(o: {
    execPath: string;
    platform: NodeJS.Platform;
    env: Env;
    home: string;
    exists: (path: string) => boolean;
}): string {
    const path = o.platform === 'win32' ? win32 : posix;
    const portable = path.join(path.dirname(o.execPath), PORTABLE_DATA_DIRNAME);
    return o.exists(portable)
        ? portable
        : appDataDir(o.platform, o.env, o.home);
}

export function browserCommand(
    platform: NodeJS.Platform,
    env: Env,
    url: string
): string[] | undefined {
    // rundll32 takes the URL as one argument, so no shell quoting is involved.
    if (platform === 'win32')
        return ['rundll32', 'url.dll,FileProtocolHandler', url];
    if (env.SSH_CONNECTION || env.SSH_TTY) return undefined;
    if (platform === 'darwin') return ['open', url];
    return env.DISPLAY || env.WAYLAND_DISPLAY ? ['xdg-open', url] : undefined;
}

export function canOpenBrowser(platform: NodeJS.Platform, env: Env): boolean {
    return browserCommand(platform, env, 'http://localhost') !== undefined;
}

type Spawn = (
    cmd: string[],
    opts: { stdin: 'ignore'; stdout: 'ignore'; stderr: 'ignore' }
) => { unref(): void };

export function openBrowser(
    url: string,
    deps: {
        platform: NodeJS.Platform;
        env: Env;
        spawn: Spawn;
        log: (line: string) => void;
    } = {
        platform: process.platform,
        env: process.env,
        spawn: Bun.spawn,
        log: console.log,
    }
): void {
    const cmd = browserCommand(deps.platform, deps.env, url);
    if (!cmd) return;
    try {
        deps.spawn(cmd, {
            stdin: 'ignore',
            stdout: 'ignore',
            stderr: 'ignore',
        }).unref();
        deps.log(`Opening ${url} in your browser.`);
    } catch {
        deps.log(`Could not open a browser; open ${url} yourself.`);
    }
}

/** How many processes share this console; undefined off Windows or if the call fails. */
export function consoleProcessCount(): number | undefined {
    if (process.platform !== 'win32') return undefined;
    try {
        const kernel32 = dlopen('kernel32.dll', {
            GetConsoleProcessList: {
                args: [FFIType.ptr, FFIType.u32],
                returns: FFIType.u32,
            },
        });
        try {
            return kernel32.symbols.GetConsoleProcessList(
                new Uint32Array(2),
                2
            );
        } finally {
            kernel32.close();
        }
    } catch {
        return undefined;
    }
}

export function consoleWindowVisible(): boolean {
    if (process.platform !== 'win32') return false;
    try {
        const kernel32 = dlopen('kernel32.dll', {
            GetConsoleWindow: { args: [], returns: FFIType.ptr },
        });
        const user32 = dlopen('user32.dll', {
            IsWindowVisible: { args: [FFIType.ptr], returns: FFIType.i32 },
        });
        try {
            const hwnd = kernel32.symbols.GetConsoleWindow();
            return hwnd !== null && user32.symbols.IsWindowVisible(hwnd) !== 0;
        } finally {
            kernel32.close();
            user32.close();
        }
    } catch {
        return false;
    }
}

/**
 * Explorer gives a double-clicked binary a console of its own, which closes
 * the moment the process exits. A terminal shares its console with the shell.
 * A hidden console (a service wrapper) has nobody to press Enter.
 */
export function ownsConsoleWindow(o: {
    platform: NodeJS.Platform;
    stdinIsTTY: boolean;
    consoleProcessCount: () => number | undefined;
    consoleWindowVisible: () => boolean;
}): boolean {
    return (
        o.platform === 'win32' &&
        o.stdinIsTTY &&
        o.consoleProcessCount() === 1 &&
        o.consoleWindowVisible()
    );
}

/** Prints a startup error; in a console window of its own, waits for Enter so it can be read. */
export function exitOnStartupError(
    message: string,
    deps: {
        error: (line: string) => void;
        ownsConsole: () => boolean;
        pause: () => void;
        exit: (code: number) => never;
    } = {
        error: console.error,
        ownsConsole: () =>
            ownsConsoleWindow({
                platform: process.platform,
                stdinIsTTY: process.stdin.isTTY === true,
                consoleProcessCount,
                consoleWindowVisible,
            }),
        pause: () => void prompt('Press Enter to close this window.'),
        exit: (code) => process.exit(code),
    }
): never {
    deps.error(message);
    if (deps.ownsConsole()) deps.pause();
    return deps.exit(1);
}
