import test from 'node:test';
import assert from 'node:assert/strict';
import { findMDLinks } from '../src/utils/links.ts';

const find = text => findMDLinks(text, 0).map(({ type, linkText }) => [type, linkText]);

test('each kind of link alone', () => {
    assert.deepEqual(find('[[Note]] and [[Note|alias]]'), [['internal', 'Note'], ['internal', 'Note']]);
    assert.deepEqual(find('[a](../some%20note.md)'), [['internal', '../some%20note.md']]);
    assert.deepEqual(find('[a](https://example.com)'), [['external', 'https://example.com']]);
    assert.deepEqual(find('[a](jira://bla-bla)'), [['external', 'jira://bla-bla']]);
    assert.deepEqual(find('see https://example.com/x now'), [['external', 'https://example.com/x']]);
});

test('a note link and a web link in one line stay two links', () => {
    const text = 'See [Two](Target%20Two.md) and [site](https://example.com).';
    assert.deepEqual(findMDLinks(text, 100), [
        { index: 104, type: 'internal', linkText: 'Target%20Two.md' },
        { index: 131, type: 'external', linkText: 'https://example.com' },
    ]);
});

test('many links in one line, in any order', () => {
    assert.deepEqual(find('[a](one.md) [b](https://b.com) [c](two.md) [[W]] [d](file://d) https://e.com'), [
        ['internal', 'one.md'], ['external', 'https://b.com'], ['internal', 'two.md'],
        ['internal', 'W'], ['external', 'file://d'], ['external', 'https://e.com'],
    ]);
    assert.deepEqual(find('[a](one.md) and text (https://b.com)'), [['internal', 'one.md']]);
});

test('parentheses inside a link stay in the link', () => {
    assert.deepEqual(find('[a](https://en.wikipedia.org/wiki/Foo_(bar)) [b](note%20(1).md)'),
        [['external', 'https://en.wikipedia.org/wiki/Foo_(bar)'], ['internal', 'note%20(1).md']]);
});
