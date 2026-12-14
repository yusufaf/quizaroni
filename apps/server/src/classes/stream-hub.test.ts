import { describe, expect, test } from 'bun:test';
import { type StreamMessage, StreamHub } from './stream-hub';

const policy: StreamMessage = { event: 'policy', data: { policy: 'all' } };

function recorder() {
    const sent: StreamMessage[] = [];
    let closed = 0;
    return {
        sent,
        closed: () => closed,
        subscriber: {
            send: (m: StreamMessage) => sent.push(m),
            close: () => {
                closed++;
            },
        },
    };
}

describe('StreamHub', () => {
    test('delivers only to subscribers of the same class', () => {
        const hub = new StreamHub();
        const a = recorder();
        const b = recorder();
        hub.subscribe('a', a.subscriber);
        hub.subscribe('b', b.subscriber);
        hub.publish('a', policy);
        expect(a.sent).toEqual([policy]);
        expect(b.sent).toEqual([]);
    });

    test('unsubscribing stops delivery and empties the class', () => {
        const hub = new StreamHub();
        const a = recorder();
        const unsubscribe = hub.subscribe('a', a.subscriber);
        expect(hub.size('a')).toBe(1);
        unsubscribe();
        unsubscribe();
        hub.publish('a', policy);
        expect(a.sent).toEqual([]);
        expect(hub.size('a')).toBe(0);
    });

    test('closeAll closes every subscriber', () => {
        const hub = new StreamHub();
        const a = recorder();
        const b = recorder();
        hub.subscribe('a', a.subscriber);
        hub.subscribe('b', b.subscriber);
        hub.closeAll();
        expect(a.closed()).toBe(1);
        expect(b.closed()).toBe(1);
    });
});
