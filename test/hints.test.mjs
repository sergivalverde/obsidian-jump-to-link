import test from 'node:test';
import assert from 'node:assert/strict';
import { assignLetters, getLinkHintLetters, matchTyped } from '../src/utils/hints.ts';

const DEFAULT = 'sadfjklewcmpgh';

/** The upstream algorithm (Jump to Link 0.5.15), good for up to alphabet² labels */
function upstream(alphabet, count) {
    const letters = [...alphabet.toUpperCase()];
    const prefixCount = Math.min(Math.max(Math.ceil((count - letters.length) / (letters.length - 1)), 0), letters.length);
    const prefixes = letters.slice(0, prefixCount);
    return [...letters.slice(prefixCount), ...prefixes.flatMap(p => letters.map(l => p + l))].slice(0, count);
}

test('labels are the same as upstream while two letters are enough', () => {
    for (const alphabet of [DEFAULT, 'asdfghjklqwertyuiopzxcvbnm', 'ab']) {
        for (let n = 0; n <= alphabet.length ** 2; n++) {
            assert.deepEqual(getLinkHintLetters(alphabet, n), upstream(alphabet, n), `${alphabet} ${n}`);
        }
    }
});

test('there is always one unique, prefix-free label per match', () => {
    for (const alphabet of [DEFAULT, 'abc', 'ab']) {
        for (const n of [1, 13, 14, 15, 196, 197, 198, 441, 1000, 2744, 3000]) {
            const labels = getLinkHintLetters(alphabet, n);
            assert.equal(labels.length, n);
            assert.equal(new Set(labels).size, n);
            assert.ok(labels.every(l => /^[A-Z]+$/.test(l)));
            const all = new Set(labels);
            for (const label of labels) {
                for (let i = 1; i < label.length; i++) assert.ok(!all.has(label.slice(0, i)), `${label} has a prefix label`);
            }
        }
    }
});

test('past two letters, only the labels that need it get a third letter', () => {
    const lengths = getLinkHintLetters(DEFAULT, 197).map(l => l.length);
    assert.deepEqual([lengths.filter(l => l === 2).length, lengths.filter(l => l === 3).length], [195, 2]);
});

test('odd alphabets: repeated letters, one letter, none', () => {
    assert.deepEqual(getLinkHintLetters('aAb', 3), ['B', 'AA', 'AB']);
    assert.deepEqual(getLinkHintLetters('a', 3), ['A']);
    assert.deepEqual(getLinkHintLetters('', 3), []);
});

test('assignLetters labels in order and leaves out hints with no label', () => {
    const hints = [1, 2, 3].map(id => ({ id, letter: 'old' }));
    assert.deepEqual(assignLetters(hints, 'xyz').map(h => h.letter), ['X', 'Y', 'Z']);
    assert.deepEqual(assignLetters(hints, 'x').map(h => h.id), [1]);
    assert.equal(hints[2].letter, undefined);
});

test('matchTyped: match, prefix, miss', () => {
    const hints = ['A', 'SA', 'SDA', 'SDB'].map(letter => ({ letter }));
    assert.equal(matchTyped(hints, 'a').match, hints[0]);
    assert.deepEqual(matchTyped(hints, 'S'), { match: undefined, rest: hints.slice(1) });
    assert.deepEqual(matchTyped(hints, 'SD').rest, hints.slice(2));
    assert.equal(matchTyped(hints, 'SDB').match, hints[3]);
    assert.deepEqual(matchTyped(hints, 'ESCAPE'), { match: undefined, rest: [] });
    assert.deepEqual(matchTyped(hints, 'SESCAPE'), { match: undefined, rest: [] });
});
