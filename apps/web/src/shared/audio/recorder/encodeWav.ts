/** Writes mono samples between -1 and 1 as a 16-bit PCM WAV file. */
export function encodeWav(
    samples: Float32Array,
    sampleRate: number
): ArrayBuffer {
    const HEADER = 44;
    const dataBytes = samples.length * 2;
    const buffer = new ArrayBuffer(HEADER + dataBytes);
    const view = new DataView(buffer);
    const text = (at: number, value: string) =>
        [...value].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));

    text(0, 'RIFF');
    view.setUint32(4, HEADER - 8 + dataBytes, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, dataBytes, true);
    samples.forEach((sample, i) => {
        // Past full scale, a 16-bit sample would wrap around into a click.
        const clipped = Math.max(-1, Math.min(1, sample));
        view.setInt16(HEADER + i * 2, Math.round(clipped * 0x7fff), true);
    });
    return buffer;
}
