import { useSyncExternalStore } from 'react';
import type { CardFileMetadata } from 'shared/types';
import type { ListenText } from 'shared/utilities/cardLanguage';
import { pickVoice, speaks } from './pickVoice';
import { type Sound, withoutHints } from './soundsFor';

type Clip = Pick<CardFileMetadata, 'signedURL' | 'size'>;
type Outcome = 'ended' | 'stopped' | 'blocked' | 'failed';
type State = {
    /** The URL of the clip that is loading or playing. */
    playing: string | undefined;
    failed: ReadonlySet<string>;
    /** The text that Listen is reading or about to read. */
    listening: string | undefined;
};

/**
 * Clips up to this size load in full before they play: they are then ready
 * when a card flips, and the service worker can keep them for offline use.
 * Larger ones stream.
 */
export const FULL_LOAD_BYTES = 3_000_000;
const MAX_LOADED = 20;

let state: State = {
    playing: undefined,
    failed: new Set(),
    listening: undefined,
};
const listeners = new Set<() => void>();
const setState = (next: Partial<State>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
};

// One element for the whole app, so two clips can't overlap. Safari also lets
// an element that a tap has started play again without one.
let element: HTMLAudioElement | undefined;
let unlocked = false;
let finish: ((outcome: Outcome) => void) | undefined;
// One silent sample.
const SILENCE =
    'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
// Speech that nothing refers to can be collected before its end event.
let utterance: SpeechSynthesisUtterance | undefined;
// Goes up with every start and stop, so whatever was waiting knows it's over.
let run = 0;

const loaded = new Map<string, string>();
const loading = new Map<string, Promise<string>>();

const setFailed = (url: string, failed: boolean) => {
    if (state.failed.has(url) === failed) return;
    const next = new Set(state.failed);
    if (failed) next.add(url);
    else next.delete(url);
    setState({ failed: next });
};

const loadsInFull = ({ size }: Clip) => size > 0 && size <= FULL_LOAD_BYTES;

function load({ signedURL }: Clip): Promise<string> {
    const pending = loading.get(signedURL);
    if (pending) return pending;
    const request = (async () => {
        const res = await fetch(signedURL);
        if (!res.ok) throw new Error(`Clip failed with ${res.status}`);
        const objectURL = URL.createObjectURL(await res.blob());
        loaded.set(signedURL, objectURL);
        for (const [url, old] of loaded) {
            if (loaded.size <= MAX_LOADED) break;
            if (url === state.playing) continue;
            URL.revokeObjectURL(old);
            loaded.delete(url);
        }
        return objectURL;
    })().finally(() => loading.delete(signedURL));
    loading.set(signedURL, request);
    return request;
}

/** Gets clips ready, so they can start inside the tap that asks for them. */
export function preloadClips(clips: Clip[]): void {
    for (const clip of clips) {
        if (!loadsInFull(clip) || loaded.has(clip.signedURL)) continue;
        // Playing it tries again and reports the failure.
        load(clip).catch(() => undefined);
    }
}

/**
 * Safari only lets a tap start sound, and loading a clip outlasts the tap.
 * Playing silence during the tap lets the element play the clip later.
 */
function unlock(): void {
    if (unlocked) return;
    const audio = (element ??= new Audio());
    audio.src = SILENCE;
    audio.play().then(
        () => (unlocked = true),
        () => undefined
    );
}

function playElement(src: string): Promise<Outcome> {
    const audio = (element ??= new Audio());
    return new Promise((resolve) => {
        finish = resolve;
        audio.onended = () => resolve('ended');
        audio.onerror = () => resolve('failed');
        audio.src = src;
        audio.play().catch((error: unknown) => {
            const { name } = error as DOMException;
            // Being stopped rejects with AbortError; stopping resolves first.
            if (name === 'AbortError') resolve('stopped');
            else resolve(name === 'NotAllowedError' ? 'blocked' : 'failed');
        });
    });
}

async function playClip(clip: Clip, id: number): Promise<Outcome> {
    const url = clip.signedURL;
    setFailed(url, false);
    setState({ playing: url });
    let src = loaded.get(url) ?? url;
    if (src === url && loadsInFull(clip)) {
        unlock();
        try {
            src = await load(clip);
        } catch {
            if (id === run) setFailed(url, true);
            return 'failed';
        }
        if (id !== run) return 'stopped';
    }
    const outcome = await playElement(src);
    if (outcome === 'failed') setFailed(url, true);
    return outcome;
}

function speak(
    text: string,
    lang?: string,
    preferredURI?: string
): Promise<Outcome> {
    const { speechSynthesis } = window;
    if (!speechSynthesis) return Promise.resolve('failed');
    return new Promise((resolve) => {
        finish = resolve;
        const speech = new SpeechSynthesisUtterance(text);
        utterance = speech;
        const voice = pickVoice(speechSynthesis.getVoices(), {
            lang,
            preferredURI,
        });
        if (voice) speech.voice = voice;
        // The browser may still have a voice that it doesn't list yet.
        else if (lang) speech.lang = lang;
        speech.onend = () => resolve('ended');
        speech.onerror = () => resolve('failed');
        speechSynthesis.speak(speech);
    });
}

/** Stops the clip or speech that is playing, whoever started it. */
export function stopCardAudio(): void {
    run++;
    finish?.('stopped');
    finish = undefined;
    element?.pause();
    if (utterance) {
        utterance = undefined;
        window.speechSynthesis?.cancel();
    }
    if (state.playing || state.listening) {
        setState({ playing: undefined, listening: undefined });
    }
}

/**
 * Plays sounds one after another, instead of whatever was playing. Returns a
 * function that stops them, and does nothing once something else plays.
 */
export function playSounds(sounds: Sound[], voiceURI?: string): () => void {
    stopCardAudio();
    const id = run;
    void (async () => {
        for (const sound of sounds) {
            if (sound.kind === 'speech') {
                await speak(sound.text, sound.lang, voiceURI);
            } else {
                const outcome = await playClip(sound.clip, id);
                if (id !== run) return;
                setState({ playing: undefined });
                // The browser wants a tap first, so the rest won't play either.
                if (outcome === 'blocked') return;
                if (outcome === 'failed' && sound.fallback) {
                    await speak(sound.fallback, sound.lang, voiceURI);
                }
            }
            if (id !== run) return;
        }
        utterance = undefined;
    })();
    return () => {
        if (id === run) stopCardAudio();
    };
}

const VOICES_WAIT_MS = 2000;

/** The device's voices. Chrome lists none until it has loaded them. */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
    const { speechSynthesis } = window;
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            speechSynthesis.removeEventListener('voiceschanged', done);
            resolve(speechSynthesis.getVoices());
        };
        const timer = setTimeout(done, VOICES_WAIT_MS);
        speechSynthesis.addEventListener('voiceschanged', done);
    });
}

/**
 * Makes Chrome load its voices, so a later tap finds them ready: speech that
 * starts long after a tap may be blocked.
 */
export function preloadVoices(): void {
    window.speechSynthesis?.getVoices();
}

const listenKey = ({ text, lang }: ListenText) => `${lang}:${text}`;

/**
 * Reads a text in its language instead of whatever was playing. Unlike
 * `playSounds`, it never falls back to a voice for another language: hearing a
 * word pronounced wrongly is worse than not hearing it. `stop` does nothing once
 * something else plays.
 */
export function listen(
    what: ListenText,
    preferredURI?: string
): { stop: () => void; outcome: Promise<Outcome | 'noVoice'> } {
    stopCardAudio();
    const id = run;
    return {
        stop: () => {
            if (id === run) stopCardAudio();
        },
        outcome: readInLanguage(what, id, preferredURI),
    };
}

async function readInLanguage(
    what: ListenText,
    id: number,
    preferredURI?: string
): Promise<Outcome | 'noVoice'> {
    const { speechSynthesis } = window;
    if (!speechSynthesis) return 'noVoice';
    setState({ listening: listenKey(what) });
    // Asked for in the tap itself when possible, which Safari needs.
    let voices = speechSynthesis.getVoices();
    if (voices.length === 0) {
        voices = await loadVoices();
        if (id !== run) return 'stopped';
    }
    const { lang } = what;
    const voice = pickVoice(voices, { lang, preferredURI });
    const outcome =
        voice && speaks(voice, lang)
            ? await speak(withoutHints(what.text.trim()), lang, preferredURI)
            : 'noVoice';
    if (id === run) stopCardAudio();
    return outcome;
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Whether this clip is playing, and whether it failed the last time. */
export function useClipState({ signedURL }: Clip) {
    const { playing, failed } = useSyncExternalStore(subscribe, () => state);
    return { playing: playing === signedURL, failed: failed.has(signedURL) };
}

export function useIsListening(what: ListenText): boolean {
    const { listening } = useSyncExternalStore(subscribe, () => state);
    return listening === listenKey(what);
}
