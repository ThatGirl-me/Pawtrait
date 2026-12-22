import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { cleanDescription, cleanText, pickDescription } = await import('../src/util.js');

const card = `Miso is an innkeeper. ${'She has ginger fur. '.repeat(200)}Her tail is white.`;

test('descriptions are never shortened', () => {
    assert.equal(pickDescription('', card), card);
    assert.equal(pickDescription(card, 'Something else'), card);
});

test('a copy that older versions cut gives way to the card, but own text stays', () => {
    assert.equal(pickDescription(card.slice(0, 1000).trim(), card), card);
    const own = `${card.slice(0, 950).trim()} and a red hat`;
    assert.equal(pickDescription(own, card), own);
    assert.equal(pickDescription('Miso is an innkeeper.', card), 'Miso is an innkeeper.');
});

test('text in code blocks, after < and around old placeholders is kept', () => {
    assert.equal(cleanDescription('```yaml\nHair: red\n```\n<BOT> likes <USER>'), 'Hair: red {{char}} likes {{user}}');
    assert.equal(cleanText('Weighs < 50 kg <3 <b>Tall</b> <!-- note -->'), 'Weighs < 50 kg <3 Tall');
});
