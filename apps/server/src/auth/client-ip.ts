import { isIP } from 'node:net';
import { getConnInfo } from '@hono/bun';
import type { Context } from 'hono';

// One trusted proxy hop: the rightmost X-Forwarded-For entry is the address
// that proxy saw. Anything to its left is client-supplied.
export function pickClientIp(
    socketIp: string | undefined,
    forwardedFor: string | undefined,
    trustProxy: boolean
): string | undefined {
    if (trustProxy && forwardedFor) {
        const rightmost = forwardedFor.split(',').at(-1)?.trim() ?? '';
        if (isIP(rightmost)) return rightmost;
    }
    return socketIp;
}

export function socketIp(c: Context): string | undefined {
    try {
        return getConnInfo(c).remote.address;
    } catch {
        return undefined;
    }
}

// The 16-bit groups of an address isIP already accepted as IPv6, with `::`
// filled in and a dotted IPv4 tail counted as two groups.
function ipv6Groups(addr: string): number[] {
    let text = addr;
    const tail: number[] = [];
    const dotted = /^(?<head>.*:)(?<v4>\d+\.\d+\.\d+\.\d+)$/.exec(text)?.groups;
    if (dotted?.head && dotted.v4) {
        const [a = 0, b = 0, c = 0, d = 0] = dotted.v4.split('.').map(Number);
        tail.push((a << 8) | b, (c << 8) | d);
        text = dotted.head.endsWith('::')
            ? dotted.head
            : dotted.head.slice(0, -1);
    }
    const [head, rest] = text.split('::');
    const parse = (part: string | undefined) =>
        part ? part.split(':').map((g) => parseInt(g, 16)) : [];
    const left = parse(head);
    const right = [...parse(rest), ...tail];
    if (rest === undefined) return [...left, ...tail];
    return [
        ...left,
        ...Array(8 - left.length - right.length).fill(0),
        ...right,
    ];
}

// One rate-limit bucket per IPv4 address and per IPv6 /64 (one home or VPS
// gets a whole /64), with IPv4-mapped IPv6 unwrapped. Same folding as Better
// Auth's default ipv6Subnet.
export function ipRateKey(ip: string): string {
    const addr = ip.replace(/%.*$/, '').toLowerCase();
    if (isIP(addr) !== 6) return addr;
    const groups = ipv6Groups(addr);
    if (groups.length !== 8) return addr;
    const [, , , , , mark, hi = 0, lo = 0] = groups;
    if (groups.slice(0, 5).every((g) => g === 0) && mark === 0xffff) {
        return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
    }
    return `${groups
        .slice(0, 4)
        .map((g) => g.toString(16))
        .join(':')}::/64`;
}
