import { vi } from 'vite-plus/test';

// Test helper only: jsdom plays no media.

/** Replaces the browser's audio and speech, and records what they played. */
export function fakeAudio() {
    const played: string[] = [];
    const rejections: Record<string, string> = {};
    const elements: FakeAudio[] = [];
    /** Silent clips, played to get the browser's permission. */
    const unlocks = { count: 0 };
    let speech: { text: string; onend?: () => void } | undefined;

    class FakeAudio {
        src = '';
        paused = true;
        onended?: () => void;
        onerror?: () => void;
        constructor() {
            elements.push(this);
        }
        play() {
            const name = rejections[this.src];
            if (name) return Promise.reject(new DOMException('no', name));
            this.paused = false;
            if (this.src.startsWith('data:')) unlocks.count++;
            else played.push(this.src);
            return Promise.resolve();
        }
        pause() {
            this.paused = true;
        }
    }
    const cancel = vi.fn();
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
            constructor(public text: string) {}
        }
    );
    vi.stubGlobal('speechSynthesis', {
        cancel,
        getVoices: () => [],
        speak: (u: { text: string }) => {
            speech = u;
            played.push(`speech:${u.text}`);
        },
    });
    const fetched = vi.fn(async (url: string) => ({
        ok: !rejections[`fetch:${url}`],
        status: 404,
        blob: async () => ({ url }),
    }));
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal(
        'URL',
        Object.assign(URL, {
            createObjectURL: (blob: { url: string }) => `blob:${blob.url}`,
            revokeObjectURL: vi.fn(),
        })
    );
    return {
        played,
        rejections,
        elements,
        unlocks,
        cancel,
        fetched,
        endClip: () => elements.at(-1)?.onended?.(),
        endSpeech: () => speech?.onend?.(),
    };
}
