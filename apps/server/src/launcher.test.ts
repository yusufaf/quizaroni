import { describe, expect, test } from 'bun:test';
import {
    appDataDir,
    binaryDataDir,
    browserCommand,
    canOpenBrowser,
    exitOnStartupError,
    openBrowser,
    ownsConsoleWindow,
} from './launcher';

const URL = 'http://localhost:8080';

describe('appDataDir', () => {
    test('uses LOCALAPPDATA on Windows, spaces and all', () => {
        expect(
            appDataDir(
                'win32',
                { LOCALAPPDATA: 'C:\\Users\\Ada Lovelace\\AppData\\Local' },
                'C:\\Users\\Ada Lovelace'
            )
        ).toBe('C:\\Users\\Ada Lovelace\\AppData\\Local\\Quizaroni');
    });

    test('falls back to the home AppData\\Local folder on Windows', () => {
        expect(appDataDir('win32', {}, 'C:\\Users\\Ada')).toBe(
            'C:\\Users\\Ada\\AppData\\Local\\Quizaroni'
        );
    });

    test('uses Application Support on macOS', () => {
        expect(appDataDir('darwin', {}, '/Users/ada')).toBe(
            '/Users/ada/Library/Application Support/Quizaroni'
        );
    });

    test('uses an absolute XDG_DATA_HOME on Linux', () => {
        expect(
            appDataDir('linux', { XDG_DATA_HOME: '/xdg' }, '/home/ada')
        ).toBe('/xdg/quizaroni');
    });

    test('ignores a relative XDG_DATA_HOME', () => {
        expect(appDataDir('linux', { XDG_DATA_HOME: 'rel' }, '/home/ada')).toBe(
            '/home/ada/.local/share/quizaroni'
        );
    });
});

describe('binaryDataDir', () => {
    const execPath =
        'C:\\Program Files Portable\\Quizaroni\\quizaroni-windows-x64.exe';
    const portable = 'C:\\Program Files Portable\\Quizaroni\\quizaroni-data';
    const base = {
        execPath,
        platform: 'win32' as const,
        env: { LOCALAPPDATA: 'C:\\Users\\Ada\\AppData\\Local' },
        home: 'C:\\Users\\Ada',
    };

    test('prefers a quizaroni-data folder next to the binary', () => {
        expect(binaryDataDir({ ...base, exists: (p) => p === portable })).toBe(
            portable
        );
    });

    test('otherwise uses the app-data folder', () => {
        expect(binaryDataDir({ ...base, exists: () => false })).toBe(
            'C:\\Users\\Ada\\AppData\\Local\\Quizaroni'
        );
    });
});

describe('browserCommand', () => {
    test.each([
        ['win32', {}, ['rundll32', 'url.dll,FileProtocolHandler', URL]],
        ['darwin', {}, ['open', URL]],
        ['linux', { DISPLAY: ':0' }, ['xdg-open', URL]],
        ['linux', { WAYLAND_DISPLAY: 'wayland-0' }, ['xdg-open', URL]],
        ['linux', {}, undefined],
        ['darwin', { SSH_CONNECTION: '1.2.3.4 22 5.6.7.8 22' }, undefined],
        ['linux', { DISPLAY: ':0', SSH_TTY: '/dev/pts/0' }, undefined],
    ] as const)('%s %o', (platform, env, expected) => {
        expect(browserCommand(platform, env, URL)).toEqual(
            expected === undefined ? undefined : [...expected]
        );
    });
});

describe('canOpenBrowser', () => {
    test.each([
        ['win32', {}, true],
        ['linux', { DISPLAY: ':0' }, true],
        ['linux', {}, false],
        ['darwin', { SSH_CONNECTION: '1.2.3.4 22 5.6.7.8 22' }, false],
    ] as const)('%s %o', (platform, env, expected) => {
        expect(canOpenBrowser(platform, env)).toBe(expected);
    });
});

describe('openBrowser', () => {
    const run = (
        env: Record<string, string>,
        spawn: (cmd: string[]) => { unref(): void }
    ) => {
        const logs: string[] = [];
        const calls: string[][] = [];
        openBrowser(URL, {
            platform: 'linux',
            env,
            spawn: (cmd) => {
                calls.push(cmd);
                return spawn(cmd);
            },
            log: (line) => logs.push(line),
        });
        return { logs, calls };
    };

    test('spawns the browser command without waiting for it', () => {
        let unrefs = 0;
        const { logs, calls } = run({ DISPLAY: ':0' }, () => ({
            unref: () => {
                unrefs++;
            },
        }));
        expect(calls).toEqual([['xdg-open', URL]]);
        expect(unrefs).toBe(1);
        expect(logs.join('\n')).toContain('Opening');
    });

    test('only logs when the browser command fails', () => {
        const { logs } = run({ DISPLAY: ':0' }, () => {
            throw new Error('Executable not found in $PATH');
        });
        expect(logs.join('\n')).toContain('Could not open a browser');
    });

    test('does nothing without a desktop', () => {
        const { logs, calls } = run({}, () => ({ unref() {} }));
        expect(calls).toEqual([]);
        expect(logs).toEqual([]);
    });
});

describe('ownsConsoleWindow', () => {
    const owns = (o: {
        platform?: NodeJS.Platform;
        stdinIsTTY?: boolean;
        count?: number | undefined;
        visible?: boolean;
    }) => {
        const calls: string[] = [];
        const result = ownsConsoleWindow({
            platform: o.platform ?? 'win32',
            stdinIsTTY: o.stdinIsTTY ?? true,
            consoleProcessCount: () => {
                calls.push('count');
                return 'count' in o ? o.count : 1;
            },
            consoleWindowVisible: () => {
                calls.push('visible');
                return o.visible ?? true;
            },
        });
        return { result, calls };
    };

    test('is true when only this process uses a visible console', () => {
        expect(owns({}).result).toBe(true);
    });

    test('is false when a terminal shares the console', () => {
        expect(owns({ count: 3 }).result).toBe(false);
    });

    test('is false when the console process count is unknown', () => {
        expect(owns({ count: undefined }).result).toBe(false);
    });

    test('is false when the console window is hidden', () => {
        expect(owns({ visible: false }).result).toBe(false);
    });

    test('is false without a TTY, and asks Windows nothing', () => {
        expect(owns({ stdinIsTTY: false })).toEqual({
            result: false,
            calls: [],
        });
    });

    test('is false off Windows, and asks Windows nothing', () => {
        expect(owns({ platform: 'linux' })).toEqual({
            result: false,
            calls: [],
        });
    });
});

describe('exitOnStartupError', () => {
    const EXITED = new Error('exited');

    const run = (ownsConsole: boolean) => {
        const events: string[] = [];
        try {
            exitOnStartupError('Could not listen on 127.0.0.1:8080: x', {
                error: (line) => events.push(`error ${line}`),
                ownsConsole: () => ownsConsole,
                pause: () => events.push('pause'),
                exit: (code) => {
                    events.push(`exit ${code}`);
                    throw EXITED;
                },
            });
        } catch (err) {
            if (err !== EXITED) throw err;
        }
        return events;
    };

    test('prints the error and waits for Enter before exiting in its own window', () => {
        expect(run(true)).toEqual([
            'error Could not listen on 127.0.0.1:8080: x',
            'pause',
            'exit 1',
        ]);
    });

    test('exits at once otherwise', () => {
        expect(run(false)).toEqual([
            'error Could not listen on 127.0.0.1:8080: x',
            'exit 1',
        ]);
    });
});
