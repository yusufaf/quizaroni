import type { StreamPolicy } from '@quizaroni/shared-types';
import type { StreamPostEvent } from './stream';

// Posts carry their row id, so a reconnect can replay them; pin and policy
// changes don't, and a reconnecting client refetches to catch them.
export type StreamMessage =
    | { event: 'post'; id: number; data: StreamPostEvent }
    | { event: 'pin'; data: { postId: number; pinned: boolean } }
    | { event: 'policy'; data: { policy: StreamPolicy } };

export type StreamSubscriber = {
    send(message: StreamMessage): void;
    close(): void;
};

// In memory: a self-hosted instance is one process (the data-dir lock), and
// the database replays whatever a restart drops.
export class StreamHub {
    private readonly classes = new Map<string, Set<StreamSubscriber>>();

    subscribe(classId: string, subscriber: StreamSubscriber): () => void {
        let subscribers = this.classes.get(classId);
        if (!subscribers) {
            subscribers = new Set();
            this.classes.set(classId, subscribers);
        }
        subscribers.add(subscriber);
        return () => {
            const current = this.classes.get(classId);
            if (!current) return;
            current.delete(subscriber);
            if (current.size === 0) this.classes.delete(classId);
        };
    }

    publish(classId: string, message: StreamMessage): void {
        for (const subscriber of this.classes.get(classId) ?? []) {
            subscriber.send(message);
        }
    }

    // On shutdown, so open streams end instead of holding the server open.
    closeAll(): void {
        for (const subscribers of this.classes.values()) {
            for (const subscriber of subscribers) subscriber.close();
        }
    }

    size(classId: string): number {
        return this.classes.get(classId)?.size ?? 0;
    }
}
