import { expect, it } from 'vite-plus/test';
import { cardKeys } from './cardKeys';

it('numbers cards that share a UUID (#382)', () => {
    const cards = ['a', 'b', 'a', 'a'].map((cardUUID) => ({ cardUUID }));
    expect(cardKeys(cards)).toEqual(['a', 'b', 'a:1', 'a:2']);
});
