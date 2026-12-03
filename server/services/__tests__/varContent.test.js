import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildVarContent, VAR_QUESTIONS } from '../gameAnalysis.js';

const img = (k) => 'x'.repeat(600) + k;

test('one frame → one image + the question for the incident', () => {
  const { blocks, count } = buildVarContent({ frame: img(1), sportLabel: 'amputee football', triggerReason: 'יד בקב', offence: 'crutch_handball' });
  assert.equal(count, 1);
  assert.equal(blocks.filter(b => b.type === 'image').length, 1);
  assert.ok(blocks.at(-1).text.includes(VAR_QUESTIONS.crutch_handball));
  assert.ok(!blocks.at(-1).text.includes('SHORT SEQUENCE'));
});

test('a fast play: a SEQUENCE, oldest first, labelled, the last one = the flagged moment; at most 8', () => {
  const frames = Array.from({ length: 11 }, (_, i) => img(i));
  const { blocks, count } = buildVarContent({ frames, sportLabel: 'amputee football', triggerReason: 'חוץ', incident: 'kick_in' });
  assert.equal(count, 8);
  const images = blocks.filter(b => b.type === 'image');
  assert.equal(images.length, 8);
  assert.equal(images[0].source.data, img(3));                 // the 8 newest, in order
  assert.equal(images[7].source.data, img(10));
  assert.ok(blocks.some(b => b.type === 'text' && b.text.includes('(the moment it was flagged)')));
  assert.ok(blocks.at(-1).text.includes('SHORT SEQUENCE'));
  assert.ok(blocks.at(-1).text.includes(VAR_QUESTIONS.kick_in));
});

test('the referee\'s own review (manual) asks for the decision; the keeper\'s handling is legal in the hand-pass question', () => {
  const { blocks } = buildVarContent({ frames: [img(1), img(2)], sportLabel: 'amputee football', triggerReason: 'בקשת השופט', incident: 'manual' });
  assert.ok(blocks.at(-1).text.includes(VAR_QUESTIONS.manual));
  assert.ok(VAR_QUESTIONS.crutch_handball.includes('goalkeeper'));
});
