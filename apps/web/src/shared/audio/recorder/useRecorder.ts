import { useCallback, useEffect, useRef, useState } from 'react';
import { stopCardAudio } from '../cardAudio';
import { encodeWav } from './encodeWav';
import { setTakePending } from './pendingTake';

export const MAX_SECONDS = 60;
const MIN_SECONDS = 0.3;
// Plenty for speech, at 48 KB a second.
const SAMPLE_RATE = 24_000;
const TICK_MS = 100;

export type RecorderPhase =
    | 'idle'
    | 'starting'
    | 'recording'
    | 'processing'
    | 'ready';
export type RecorderNotice =
    | 'denied'
    | 'noMic'
    | 'failed'
    | 'tooShort'
    // The take is kept, but the user didn't end it.
    | 'limit'
    | 'interrupted';
export type Take = { file: File; url: string };

/** Browsers hide the microphone from pages that aren't on HTTPS. */
export const canRecord = (): boolean =>
    window.isSecureContext &&
    !!navigator.mediaDevices?.getUserMedia &&
    'MediaRecorder' in window &&
    'OfflineAudioContext' in window;

// Kept for the page's life: Safari allows only a few audio contexts, and
// frees closed ones late.
let sharedContext: AudioContext | undefined;
const audioContext = () => (sharedContext ??= new AudioContext());

/**
 * Turns what the browser recorded into a mono WAV. Each browser records its
 * own format, and not every other browser plays it.
 */
async function toWav(recorded: Blob): Promise<File | undefined> {
    const decoded = await audioContext().decodeAudioData(
        await recorded.arrayBuffer()
    );
    if (decoded.duration < MIN_SECONDS) return undefined;
    const seconds = Math.min(decoded.duration, MAX_SECONDS);
    const offline = new OfflineAudioContext(
        1,
        Math.ceil(seconds * SAMPLE_RATE),
        SAMPLE_RATE
    );
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const wav = encodeWav(rendered.getChannelData(0), SAMPLE_RATE);
    // The time tells several recordings on a card apart.
    // Swedish dates are written 2026-01-31 14:05:09.
    const time = new Date().toLocaleString('sv').replace(/\D/g, '-');
    const name = `recording-${time}.wav`;
    return new File([wav], name, { type: 'audio/wav' });
}

/** Reads how loud the input is. Recording works without it. */
function levelMeter(context: AudioContext, stream: MediaStream): () => number {
    try {
        const analyser = context.createAnalyser();
        // Firefox throws when the microphone has another sample rate.
        context.createMediaStreamSource(stream).connect(analyser);
        const wave = new Float32Array(analyser.fftSize);
        return () => {
            analyser.getFloatTimeDomainData(wave);
            return Math.min(1, Math.max(...wave.map(Math.abs)));
        };
    } catch {
        return () => 0;
    }
}

const noticeFor = (error: unknown): RecorderNotice => {
    const { name } = error as DOMException;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    return name === 'NotFoundError' ? 'noMic' : 'failed';
};

/** Records one take at a time. The microphone is on only while recording. */
export function useRecorder() {
    const [phase, setPhase] = useState<RecorderPhase>('idle');
    const [notice, setNotice] = useState<RecorderNotice>();
    const [take, setTake] = useState<Take>();
    const [seconds, setSeconds] = useState(0);
    /** How loud the input is, from 0 to 1. */
    const [level, setLevel] = useState(0);

    // Goes up with every start and discard, so a late permission or decode
    // from an earlier try is dropped.
    const attempt = useRef(0);
    const recorder = useRef<MediaRecorder>();
    const release = useRef<() => void>();
    const takeURL = useRef<string>();

    const dropTake = useCallback(() => {
        if (takeURL.current) URL.revokeObjectURL(takeURL.current);
        takeURL.current = undefined;
        setTake(undefined);
    }, []);

    /** After a try that gave nothing: back to the take before it, if any. */
    const giveUp = useCallback((why?: RecorderNotice) => {
        setNotice(why);
        setPhase(takeURL.current ? 'ready' : 'idle');
    }, []);

    const stop = useCallback((why?: RecorderNotice) => {
        if (recorder.current?.state !== 'recording') return;
        setNotice(why);
        setPhase('processing');
        recorder.current.stop();
    }, []);

    const start = useCallback(async () => {
        const id = ++attempt.current;
        stopCardAudio();
        setNotice(undefined);
        setSeconds(0);
        setLevel(0);
        setPhase('starting');
        try {
            const context = audioContext();
            // Inside the tap, which Safari requires. Not awaited: it can stay
            // pending until the microphone is on.
            context.resume().catch(() => undefined);
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
            });
            const stopTracks = () =>
                stream.getTracks().forEach((track) => track.stop());
            if (id !== attempt.current) {
                stopTracks();
                return;
            }

            release.current = stopTracks;

            const readLevel = levelMeter(context, stream);
            const startedAt = performance.now();
            const timer = setInterval(() => {
                const elapsed = (performance.now() - startedAt) / 1000;
                setSeconds(Math.min(elapsed, MAX_SECONDS));
                setLevel(readLevel());
                if (elapsed >= MAX_SECONDS) stop('limit');
            }, TICK_MS);
            release.current = () => {
                release.current = undefined;
                clearInterval(timer);
                stopTracks();
            };

            const chunks: Blob[] = [];
            const current = new MediaRecorder(stream);
            recorder.current = current;
            current.ondataavailable = (e) => chunks.push(e.data);
            current.onstop = async () => {
                if (id !== attempt.current) return;
                release.current?.();
                setPhase('processing');
                try {
                    const file = await toWav(
                        new Blob(chunks, { type: current.mimeType })
                    );
                    if (id !== attempt.current) return;
                    if (!file) {
                        giveUp('tooShort');
                        return;
                    }
                    dropTake();
                    const url = URL.createObjectURL(file);
                    takeURL.current = url;
                    setTake({ file, url });
                    setPhase('ready');
                } catch {
                    if (id !== attempt.current) return;
                    giveUp('failed');
                }
            };
            // Unplugged, or taken by the system. Not sent for our own stop.
            stream.getAudioTracks()[0]?.addEventListener('ended', () => {
                if (id !== attempt.current) return;
                // The browser may already have stopped the recorder.
                setNotice('interrupted');
                stop('interrupted');
            });
            // No time slices: Safari can't decode a recording made of them.
            current.start();
            setPhase('recording');
        } catch (error) {
            if (id !== attempt.current) return;
            release.current?.();
            giveUp(noticeFor(error));
        }
    }, [dropTake, giveUp, stop]);

    /** Stops waiting for the microphone. */
    const cancelStart = useCallback(() => {
        attempt.current++;
        giveUp();
    }, [giveUp]);

    /** Turns the microphone off and forgets the take. */
    const discard = useCallback(() => {
        attempt.current++;
        release.current?.();
        if (recorder.current?.state === 'recording') recorder.current.stop();
        dropTake();
        setNotice(undefined);
        setPhase('idle');
    }, [dropTake]);

    useEffect(() => setTakePending(phase !== 'idle'), [phase]);
    useEffect(
        () => () => {
            setTakePending(false);
            attempt.current++;
            release.current?.();
            if (recorder.current?.state === 'recording') {
                recorder.current.stop();
            }
            if (takeURL.current) URL.revokeObjectURL(takeURL.current);
        },
        []
    );

    return {
        phase,
        notice,
        take,
        seconds,
        level,
        start,
        stop,
        cancelStart,
        discard,
    };
}
