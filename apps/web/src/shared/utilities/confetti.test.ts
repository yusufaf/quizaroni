import { describe, expect, it, vi } from 'vite-plus/test';
import { fireConfetti } from './confetti';

const confetti = vi.hoisted(() => vi.fn());
vi.mock('canvas-confetti', () => ({ default: confetti }));

describe('fireConfetti', () => {
    it('stays off for people who ask for reduced motion', async () => {
        fireConfetti({ particleCount: 50 });

        await vi.waitFor(() =>
            expect(confetti).toHaveBeenCalledWith({
                particleCount: 50,
                disableForReducedMotion: true,
            })
        );
    });
});
