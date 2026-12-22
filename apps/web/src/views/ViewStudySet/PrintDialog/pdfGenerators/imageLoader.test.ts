// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ImageLoader } from './imageLoader';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ImageLoader', () => {
    it('paints white behind the image, so transparency does not print black', async () => {
        vi.stubGlobal(
            'Image',
            class {
                width = 40;
                height = 30;
                onload?: () => void;
                set src(_url: string) {
                    queueMicrotask(() => this.onload?.());
                }
            }
        );
        const calls: string[] = [];
        const ctx = {
            fillStyle: '',
            fillRect: (...rect: number[]) =>
                calls.push(`fill ${ctx.fillStyle} ${rect.join(',')}`),
            drawImage: () => calls.push('draw'),
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
            ctx as unknown as ReturnType<HTMLCanvasElement['getContext']>
        );
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
            'data:image/jpeg;base64,'
        );

        await new ImageLoader().loadImageAsDataURL('/image.png');

        expect(calls).toEqual(['fill #ffffff 0,0,40,30', 'draw']);
    });
});
