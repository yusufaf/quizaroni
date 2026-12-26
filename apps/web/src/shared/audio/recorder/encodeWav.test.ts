import { describe, expect, it } from 'vite-plus/test';
import { encodeWav } from './encodeWav';

const RATE = 24_000;
const ascii = (buffer: ArrayBuffer, at: number, length: number) =>
    String.fromCharCode(...new Uint8Array(buffer, at, length));
const samplesIn = (buffer: ArrayBuffer) => [...new Int16Array(buffer, 44)];

describe('encodeWav', () => {
    it('writes the header of a mono 16-bit PCM file', () => {
        const buffer = encodeWav(new Float32Array(3), RATE);
        const view = new DataView(buffer);
        expect(buffer.byteLength).toBe(44 + 3 * 2);
        expect(ascii(buffer, 0, 4)).toBe('RIFF');
        // Everything after this field.
        expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8);
        expect(ascii(buffer, 8, 8)).toBe('WAVEfmt ');
        expect(view.getUint32(16, true)).toBe(16);
        expect(view.getUint16(20, true)).toBe(1); // PCM
        expect(view.getUint16(22, true)).toBe(1); // channels
        expect(view.getUint32(24, true)).toBe(RATE);
        expect(view.getUint32(28, true)).toBe(RATE * 2); // bytes a second
        expect(view.getUint16(32, true)).toBe(2); // bytes a sample
        expect(view.getUint16(34, true)).toBe(16); // bits a sample
        expect(ascii(buffer, 36, 4)).toBe('data');
        expect(view.getUint32(40, true)).toBe(3 * 2);
    });

    it('scales samples to 16 bits', () => {
        const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
        const [zero, half, minusHalf, full, minusFull] = samplesIn(
            encodeWav(samples, RATE)
        );
        expect(zero).toBe(0);
        expect(Math.abs(half! - 16_384)).toBeLessThanOrEqual(1);
        expect(Math.abs(minusHalf! + 16_384)).toBeLessThanOrEqual(1);
        expect(full).toBe(32_767);
        expect(minusFull).toBeLessThanOrEqual(-32_767);
    });

    it('holds samples past full scale at the limit', () => {
        const [high, low] = samplesIn(
            encodeWav(new Float32Array([1.5, -1.5]), RATE)
        );
        expect(high).toBe(32_767);
        expect(low).toBeLessThanOrEqual(-32_767);
    });

    it('writes a valid file without samples', () => {
        const buffer = encodeWav(new Float32Array(0), RATE);
        expect(buffer.byteLength).toBe(44);
        expect(new DataView(buffer).getUint32(40, true)).toBe(0);
    });

    it('writes a minute, the longest recording', () => {
        const buffer = encodeWav(new Float32Array(RATE * 60), RATE);
        expect(buffer.byteLength).toBe(44 + 2_880_000);
    });
});
