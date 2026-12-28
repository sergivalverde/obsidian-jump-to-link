import test from 'node:test';
import assert from 'node:assert/strict';
import { GRACE_AFTER_JUMP, GRACE_AFTER_WRONG_KEY, LabelKeys, matchTyped } from '../src/utils/labelKeys.ts';

const hints = ['A', 'SA', 'SD', 'DSA', 'DSD'].map(letter => ({ letter }));

/**
 * Type keys as main.ts handles them: [key, time, options]. Gives the actions, and the text that a note would get.
 */
function type(keys) {
    const labels = new LabelKeys(hints);
    let listening = true, note = '';
    const actions = keys.map(([key, time, options = {}]) => {
        const event = { key, time, repeat: false, shiftKey: false, metaKey: false, ctrlKey: false, ...options };
        const action = listening ? labels.press(event) : { type: 'pass' };
        if (action.type === 'jump') labels.close(key, time + GRACE_AFTER_JUMP);
        if (action.type === 'close') labels.close(key, key.length === 1 ? time + GRACE_AFTER_WRONG_KEY : 0);
        if (action.type === 'done') listening = false;
        if (['pass', 'done'].includes(action.type) && key.length === 1 && !event.metaKey) note += key;
        return action.type;
    });
    return { actions, note };
}

test('a label jumps and writes nothing', () => {
    assert.deepEqual(type([['s', 0], ['d', 20]]), { actions: ['filter', 'jump'], note: '' });
    assert.deepEqual(type([['d', 0], ['s', 5], ['a', 10]]), { actions: ['filter', 'filter', 'jump'], note: '' });
});

test('an extra key after a match does not get into the note', () => {
    for (const late of [0, 80, 150, 240]) {
        assert.deepEqual(type([['s', 0], ['d', 20], ['p', 20 + late]]), { actions: ['filter', 'jump', 'drop'], note: '' });
    }
});

test('a wrong key: the rest of the label does not get into the note', () => {
    assert.equal(type([['x', 0], ['s', 150], ['d', 350]]).note, '');
    assert.equal(type([['s', 0], ['x', 100], ['p', 400]]).note, '');
});

test('a key held down counts one time, and never gets into the note', () => {
    const held = { repeat: true };
    assert.deepEqual(type([['s', 0], ['s', 500, held], ['s', 530, held]]), { actions: ['filter', 'drop', 'drop'], note: '' });
    assert.equal(type([['a', 0], ['a', 500, held], ['a', 2000, held]]).note, '');
});

test('real typing after a jump, a wrong key or Escape gets into the note', () => {
    assert.equal(type([['a', 0], ['o', 260], ['k', 300]]).note, 'ok');
    assert.equal(type([['x', 0], ['o', 710], ['k', 750]]).note, 'ok');
    assert.equal(type([['Escape', 0], ['o', 10], ['k', 20]]).note, 'ok');
});

test('shortcuts and keys that write no text always pass', () => {
    assert.deepEqual(type([['a', 0], ['j', 10, { metaKey: true }], ['ArrowDown', 20], ['Escape', 30]]).actions,
        ['jump', 'pass', 'pass', 'pass']);
});

test('Shift on any letter of the label counts', () => {
    const labels = new LabelKeys(hints);
    const event = { time: 0, repeat: false, metaKey: false, ctrlKey: false };
    assert.equal(labels.press({ ...event, key: 'Shift', shiftKey: true }).type, 'pass');
    labels.press({ ...event, key: 'S', shiftKey: true });
    assert.deepEqual(labels.press({ ...event, key: 'd', shiftKey: false }), { type: 'jump', hint: hints[2], shiftKey: true });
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
