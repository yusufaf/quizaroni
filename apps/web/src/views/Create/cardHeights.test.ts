// @vitest-environment jsdom
import { afterEach, expect, it } from 'vite-plus/test';
import { placeOnScreen } from './cardHeights';

const cardAt = (top: number, height: number) => {
    const card = document.createElement('div');
    const place = { top, height };
    card.getBoundingClientRect = () =>
        ({ top: place.top, bottom: place.top + place.height }) as DOMRect;
    document.body.append(card);
    return { card, place };
};

afterEach(() => document.body.replaceChildren());

// At the top of the editor. Safari scrolled the title away when card 1 grew.
it('does not follow the height of a card below the edge of the screen', () => {
    const first = cardAt(700, 190);
    const place = placeOnScreen([first.card])!;
    const before = place();
    first.place.height = 350;
    expect(place() - before).toBe(0);
});

it('follows the visible end of a card that starts above the screen', () => {
    const above = cardAt(-600, 350);
    const reading = cardAt(-200, 350);
    const place = placeOnScreen([above.card, reading.card])!;
    const before = place();
    reading.place.top -= 160;
    expect(place() - before).toBe(-160);
    reading.place.height += 160;
    expect(place() - before).toBe(0);
});

it('uses the last card when every card is above the screen', () => {
    const cards = [cardAt(-900, 190), cardAt(-700, 190)];
    const place = placeOnScreen(cards.map(({ card }) => card))!;
    expect(place()).toBe(-510);
});
