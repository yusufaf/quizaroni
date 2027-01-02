// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CreatedBy from './CreatedBy';

const show = (hasProfile: boolean, text: (name: string) => string) =>
    render(
        <MemoryRouter>
            <p>
                <CreatedBy
                    username="turtles"
                    hasProfile={hasProfile}
                    text={text}
                />
            </p>
        </MemoryRouter>
    ).container.textContent;

it.each([
    ['at the end', (name: string) => `Created by ${name}`],
    ['at the start', (name: string) => `${name}が作成`],
])('links only the name, %s of the sentence', (_where, text) => {
    expect(show(true, text)).toBe(text('turtles'));
    const link = screen.getByRole('link', { name: 'turtles' });
    expect(link.getAttribute('href')).toBe('/u/turtles');
});

it('is plain text while the profile is off', () => {
    expect(show(false, (name) => `Created by ${name}`)).toBe(
        'Created by turtles'
    );
    expect(screen.queryByRole('link')).toBeNull();
});
