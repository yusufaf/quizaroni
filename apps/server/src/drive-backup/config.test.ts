import { expect, test } from 'bun:test';
import { ConfigError } from '../config';
import { driveBackupClient } from './config';
import { CLIENT } from './testing';
import { TokenBox } from './token-box';

test('needs the Google client only while the feature is on', () => {
    expect(driveBackupClient(false, {})).toBeUndefined();
    expect(driveBackupClient(true, { google: CLIENT })).toEqual(CLIENT);
    expect(() => driveBackupClient(true, {})).toThrow(ConfigError);
});

test('a token opens only with the same secret and user', () => {
    const sealed = new TokenBox('secret').seal('token', 'ada');
    expect(new TokenBox('secret').open(sealed, 'ada')).toBe('token');
    expect(new TokenBox('other').open(sealed, 'ada')).toBeNull();
    expect(new TokenBox('secret').open(sealed, 'bob')).toBeNull();
    expect(new TokenBox('secret').open('damaged', 'ada')).toBeNull();
});
