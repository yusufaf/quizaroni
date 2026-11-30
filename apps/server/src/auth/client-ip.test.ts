import { describe, expect, test } from 'bun:test';
import { ipRateKey, pickClientIp } from './client-ip';

const SOCKET = '10.0.0.5';

describe('pickClientIp', () => {
    test('ignores X-Forwarded-For when the proxy is not trusted', () => {
        expect(pickClientIp(SOCKET, '198.51.100.7', false)).toBe(SOCKET);
    });

    test('takes the rightmost X-Forwarded-For entry from a trusted proxy', () => {
        expect(pickClientIp(SOCKET, '198.51.100.7, 203.0.113.9', true)).toBe(
            '203.0.113.9'
        );
    });

    test('falls back to the socket when the rightmost entry is not an IP', () => {
        expect(pickClientIp(SOCKET, '198.51.100.7, garbage', true)).toBe(
            SOCKET
        );
    });

    test('falls back to the socket when there is no X-Forwarded-For', () => {
        expect(pickClientIp(SOCKET, undefined, true)).toBe(SOCKET);
    });

    test('returns undefined with no socket address and no trusted header', () => {
        expect(pickClientIp(undefined, '198.51.100.7', false)).toBeUndefined();
    });

    test('accepts an IPv6 rightmost entry', () => {
        expect(pickClientIp(SOCKET, '198.51.100.7, 2001:db8::1', true)).toBe(
            '2001:db8::1'
        );
    });
});

describe('ipRateKey', () => {
    test('keeps an IPv4 address as it is', () => {
        expect(ipRateKey('192.0.2.1')).toBe('192.0.2.1');
    });

    test('folds IPv6 addresses to their /64', () => {
        expect(ipRateKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
        expect(ipRateKey('2001:DB8:1:2:bbbb:0:0:2')).toBe('2001:db8:1:2::/64');
        expect(ipRateKey('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64');
    });

    test('unwraps IPv4-mapped IPv6', () => {
        expect(ipRateKey('::ffff:192.0.2.1')).toBe('192.0.2.1');
        expect(ipRateKey('::ffff:c000:201')).toBe('192.0.2.1');
    });

    test('drops a zone and keeps an embedded IPv4 tail in the address', () => {
        expect(ipRateKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
        expect(ipRateKey('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0::/64');
    });

    test('leaves text that is not an address alone', () => {
        expect(ipRateKey('unknown')).toBe('unknown');
    });
});
