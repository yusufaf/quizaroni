// Tells readers of card progress that a row changed, so the set page can
// reload its counts after a grade or a reset (#430). Kept apart from the
// repository so tests that mock the repository don't have to mock this too.
type Listener = () => void;

const listeners = new Set<Listener>();
let version = 0;

export function notifyCardProgressChanged(): void {
    version += 1;
    for (const listener of listeners) listener();
}

export function subscribeCardProgress(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getCardProgressVersion(): number {
    return version;
}
