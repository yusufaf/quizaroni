// Plays the clip that's most in view, like a GIF, but with controls. Readers
// who ask for less motion or less data get the still and a play button.
(() => {
    const clips = [...document.querySelectorAll('figure > video')];
    if (!clips.length) return;

    const MIN_VISIBLE = 0.6;
    const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = new Map();
    const stoppedByReader = new Set();
    // A `pause` event doesn't say who paused, so the script signs its own.
    const pausedByScript = new Set();

    const pause = (clip) => {
        // Pausing a paused clip fires no event, which would leave the mark behind.
        if (clip.paused) return;
        pausedByScript.add(clip);
        clip.pause();
    };

    const update = () => {
        if (lessMotion.matches || navigator.connection?.saveData) return;
        let best = null;
        for (const clip of clips) {
            const ratio = visible.get(clip) ?? 0;
            if (ratio < MIN_VISIBLE || stoppedByReader.has(clip)) continue;
            if (!best || ratio > visible.get(best)) best = clip;
        }
        for (const clip of clips) if (clip !== best) pause(clip);
        // Refused when the browser blocks autoplay, or when a pause comes first.
        if (best?.paused) best.play().catch(() => {});
    };

    for (const clip of clips) {
        clip.addEventListener('pause', () => {
            if (!pausedByScript.delete(clip)) stoppedByReader.add(clip);
        });
        clip.addEventListener('play', () => stoppedByReader.delete(clip));
    }

    lessMotion.addEventListener('change', () => {
        if (lessMotion.matches) clips.forEach(pause);
        else update();
    });

    const observer = new IntersectionObserver(
        (entries) => {
            for (const { target, intersectionRatio } of entries) {
                visible.set(target, intersectionRatio);
            }
            update();
        },
        { threshold: [0, 0.3, MIN_VISIBLE, 0.8, 1] }
    );
    clips.forEach((clip) => observer.observe(clip));
})();
