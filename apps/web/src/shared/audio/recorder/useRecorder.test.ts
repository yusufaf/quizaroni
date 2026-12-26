// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { MAX_SECONDS, useRecorder } from './useRecorder';

const mic = () => {
    const track = Object.assign(new EventTarget(), { stop: vi.fn() });
    return {
        track,
        stream: { getTracks: () => [track], getAudioTracks: () => [track] },
    };
};
const getUserMedia = vi.fn();
let meterFails: boolean;
let decode: () => Promise<{ duration: number }>;

class FakeRecorder {
    state = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable?: (e: { data: Blob }) => void;
    onstop?: () => void;
    start() {
        this.state = 'recording';
    }
    stop() {
        this.state = 'inactive';
        queueMicrotask(() => {
            this.ondataavailable?.({ data: new Blob(['sound']) });
            this.onstop?.();
        });
    }
}
const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
class FakeContext {
    resume = async () => undefined;
    createMediaStreamSource = () => {
        if (meterFails) throw new DOMException('', 'NotSupportedError');
        return node();
    };
    createAnalyser = () => ({
        ...node(),
        fftSize: 8,
        getFloatTimeDomainData: (wave: Float32Array) => wave.fill(0.5),
    });
    decodeAudioData = () => decode();
}
class FakeOfflineContext {
    destination = {};
    constructor(
        _channels: number,
        private length: number
    ) {}
    createBufferSource = () => ({ ...node(), start: vi.fn() });
    startRendering = async () => ({
        getChannelData: () => new Float32Array(this.length),
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    meterFails = false;
    decode = async () => ({ duration: 1 });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('OfflineAudioContext', FakeOfflineContext);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    URL.createObjectURL = vi.fn(() => 'blob:take');
    URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    getUserMedia.mockReset();
});

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const record = async () => {
    const { track, stream } = mic();
    getUserMedia.mockResolvedValueOnce(stream);
    const hook = renderHook(() => useRecorder());
    await act(() => hook.result.current.start());
    return { ...hook, track };
};

it('records a WAV and turns the microphone off', async () => {
    const { result, track } = await record();
    expect(result.current.phase).toBe('recording');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.level).toBe(0.5);
    expect(track.stop).not.toHaveBeenCalled();

    act(() => result.current.stop());
    await settle();
    expect(track.stop).toHaveBeenCalled();
    expect(result.current.phase).toBe('ready');
    expect(result.current.notice).toBeUndefined();
    const { file } = result.current.take!;
    expect(file.type).toBe('audio/wav');
    expect(file.name).toMatch(/^recording-[\d-]+\.wav$/);
    // One second, 24,000 samples of two bytes, and the header.
    expect(file.size).toBe(44 + 48_000);
});

it('stops at the limit and keeps the take', async () => {
    const { result, track } = await record();
    await act(() => vi.advanceTimersByTimeAsync(MAX_SECONDS * 1000 + 200));
    expect(result.current.phase).toBe('ready');
    expect(result.current.notice).toBe('limit');
    expect(track.stop).toHaveBeenCalled();
});

it('keeps what was recorded before the microphone disconnected', async () => {
    const { result, track } = await record();
    act(() => void track.dispatchEvent(new Event('ended')));
    await settle();
    expect(result.current.phase).toBe('ready');
    expect(result.current.notice).toBe('interrupted');
});

it('turns the microphone off when permission comes after closing', async () => {
    const { track, stream } = mic();
    let allow!: (value: unknown) => void;
    getUserMedia.mockReturnValueOnce(new Promise((r) => (allow = r)));
    const { result } = renderHook(() => useRecorder());
    act(() => void result.current.start());
    act(() => result.current.discard());
    allow(stream);
    await settle();
    expect(track.stop).toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
});

it('records without a level when the browser refuses the meter', async () => {
    const { track, stream } = mic();
    getUserMedia.mockResolvedValueOnce(stream);
    meterFails = true;
    const { result } = renderHook(() => useRecorder());
    await act(() => result.current.start());
    expect(result.current.phase).toBe('recording');
    act(() => result.current.stop());
    await settle();
    expect(result.current.phase).toBe('ready');
    expect(track.stop).toHaveBeenCalled();
});

it('turns the microphone off when recording cannot start', async () => {
    const { track, stream } = mic();
    getUserMedia.mockResolvedValueOnce(stream);
    vi.stubGlobal('MediaRecorder', function () {
        throw new DOMException('', 'NotSupportedError');
    });
    const { result } = renderHook(() => useRecorder());
    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'idle', notice: 'failed' });
    expect(track.stop).toHaveBeenCalled();
});

it('keeps the last take until a new one works', async () => {
    const { result } = await record();
    act(() => result.current.stop());
    await settle();
    const { take } = result.current;

    getUserMedia.mockRejectedValueOnce(new DOMException('', 'NotFoundError'));
    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'ready', notice: 'noMic' });
    expect(result.current.take).toBe(take);

    getUserMedia.mockResolvedValueOnce(mic().stream);
    await act(() => result.current.start());
    act(() => result.current.stop());
    await settle();
    expect(result.current.take).not.toBe(take);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
});

it('turns the microphone off when the page goes away', async () => {
    const { unmount, track } = await record();
    unmount();
    expect(track.stop).toHaveBeenCalled();
});

it.each([
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'noMic'],
    ['NotReadableError', 'failed'],
])('explains a %s', async (name, notice) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('', name));
    const { result } = renderHook(() => useRecorder());
    await act(() => result.current.start());
    expect(result.current).toMatchObject({ phase: 'idle', notice });
});

it('says when a take is too short or cannot be read, and records again', async () => {
    const { result } = await record();
    decode = async () => ({ duration: 0.1 });
    act(() => result.current.stop());
    await settle();
    expect(result.current).toMatchObject({ phase: 'idle', notice: 'tooShort' });

    getUserMedia.mockResolvedValue(mic().stream);
    decode = () => Promise.reject(new DOMException('', 'EncodingError'));
    await act(() => result.current.start());
    act(() => result.current.stop());
    await settle();
    expect(result.current).toMatchObject({ phase: 'idle', notice: 'failed' });

    decode = async () => ({ duration: 1 });
    await act(() => result.current.start());
    act(() => result.current.stop());
    await settle();
    expect(result.current.phase).toBe('ready');
    act(() => result.current.discard());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:take');
});
