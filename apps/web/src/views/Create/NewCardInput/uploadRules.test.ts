import { expect, it } from 'vite-plus/test';
import { sortUploads } from './uploadRules';

const file = (name: string, type: string, size = 1) => {
    const made = new File(['x'], name, { type });
    Object.defineProperty(made, 'size', { value: size });
    return made;
};

it('sorts images and audio, going by the name only without a type', () => {
    const png = file('a.png', 'image/png');
    const m4a = file('a.m4a', 'audio/x-m4a');
    const ogg = file('a.ogg', 'application/ogg');
    const untyped = file('a.OGG', '');
    const { accepted, problems } = sortUploads([
        png,
        m4a,
        ogg,
        untyped,
        file('video.mp3', 'video/mp4'),
    ]);
    expect(accepted).toEqual({ image: [png], audio: [m4a, ogg, untyped] });
    expect([...problems]).toEqual(['type']);
});

it('refuses empty files and files over 25 MB', () => {
    const biggest = file('b.mp3', 'audio/mpeg', 25_000_000);
    const { accepted, problems } = sortUploads([
        file('a.mp3', 'audio/mpeg', 0),
        biggest,
        file('c.png', 'image/png', 25_000_001),
    ]);
    expect(accepted).toEqual({ image: [], audio: [biggest] });
    expect([...problems]).toEqual(['empty', 'tooLarge']);
});
