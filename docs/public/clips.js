// Plays the clip that's most in view, like a GIF, but with controls. Readers
// who ask for less motion or less data get the still and a play button.
(() => {
    const clips = [...document.querySelectorAll('figure > video')];
    if (!clips.length) return;

    const MIN_VISIBLE = 0.6;
    const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = new Map();
    const stoppedByReader = new Set();
    let startedByReader = null;
    // `play` and `pause` events don't say who caused them, so the script marks
    // its own.
    const playedByScript = new Set();
    const pausedByScript = new Set();

    const play = (clip) => {
        if (!clip.paused) return;
        playedByScript.add(clip);
        // Refused when the browser blocks autoplay, or when a pause comes first.
        clip.play().catch(() => playedByScript.delete(clip));
    };
    const pause = (clip) => {
        // Pausing a paused clip fires no event, which would leave the mark behind.
        if (clip.paused) return;
        pausedByScript.add(clip);
        clip.pause();
    };

    const mostVisible = () => {
        if (lessMotion.matches || navigator.connection?.saveData) return null;
        let best = null;
        for (const clip of clips) {
            const ratio = visible.get(clip) ?? 0;
            if (ratio < MIN_VISIBLE || stoppedByReader.has(clip)) continue;
            if (!best || ratio > visible.get(best)) best = clip;
        }
        return best;
    };

    const update = () => {
        if (startedByReader && !visible.get(startedByReader)) {
            startedByReader = null;
        }
        const current = startedByReader ?? mostVisible();
        for (const clip of clips) if (clip !== current) pause(clip);
        if (current) play(current);
    };

    for (const clip of clips) {
        clip.addEventListener('play', () => {
            if (playedByScript.delete(clip)) return;
            stoppedByReader.delete(clip);
            startedByReader = clip;
            update();
        });
        clip.addEventListener('pause', () => {
            if (pausedByScript.delete(clip)) return;
            // Some browsers pause videos in a tab nobody is looking at.
            if (document.hidden) return;
            stoppedByReader.add(clip);
            if (startedByReader === clip) startedByReader = null;
        });
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) update();
    });
    lessMotion.addEventListener('change', () => {
        startedByReader = null;
        update();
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
