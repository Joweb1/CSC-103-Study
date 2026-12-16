import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abbreviateSourceTitle,
  computeMostUsedFeature,
  formatRelativeLastSeen,
  isUserActiveRecently,
  truncateText,
} from './flashcardFormat';

test('abbreviateSourceTitle shortens long official CSC 103 PDF filenames cleanly within card width', () => {
  const s1 = abbreviateSourceTitle(
    'Lecture_1_Meaning_History_and_Generations_of_Computers.pdf',
    'Lecture 1'
  );
  assert.ok(s1.length <= 24, `Expected <= 24 chars, got "${s1}" (${s1.length})`);
  assert.match(s1, /^Lec 1 · /);

  const s6 = abbreviateSourceTitle(
    'Lecture_6_Computer_Application_Areas_and_Technological_Trends.pdf',
    'Lecture 6'
  );
  assert.ok(s6.length <= 24, `Expected <= 24 chars, got "${s6}" (${s6.length})`);
  assert.match(s6, /^Lec 6 · /);

  const customLong = abbreviateSourceTitle(
    'CSC103_Supplemental_Advanced_Microprocessor_Architecture_Notes_2026.pdf',
    ''
  );
  assert.ok(customLong.length <= 24, `Expected <= 24 chars, got "${customLong}" (${customLong.length})`);
});

test('truncateText leaves short strings intact and adds ellipsis to long strings', () => {
  assert.equal(truncateText('Short', 10), 'Short');
  assert.equal(truncateText('A very long study deck title here', 15), 'A very long st…');
});

test('computeMostUsedFeature identifies primary feature accurately', () => {
  assert.equal(
    computeMostUsedFeature({ gamesPlayed: 0, cbtCompleted: 0, cardsStudied: 0 }),
    'New Member'
  );
  assert.equal(
    computeMostUsedFeature({ gamesPlayed: 5, cbtCompleted: 1, cardsStudied: 3 }),
    'Flashcard Game'
  );
  assert.equal(
    computeMostUsedFeature({ gamesPlayed: 1, cbtCompleted: 4, cardsStudied: 2 }),
    'CBT Practice'
  );
  assert.equal(
    computeMostUsedFeature({ gamesPlayed: 0, cbtCompleted: 1, cardsStudied: 20 }),
    'Study Deck'
  );
});

test('isUserActiveRecently and formatRelativeLastSeen evaluate activity accurately', () => {
  const now = 1_700_000_000_000;
  const twoMinAgo = new Date(now - 2 * 60 * 1000).toISOString();
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();

  assert.equal(isUserActiveRecently(twoMinAgo, now), true);
  assert.equal(isUserActiveRecently(twoHoursAgo, now), false);
  assert.equal(formatRelativeLastSeen(twoMinAgo, now), '2m ago');
  assert.equal(formatRelativeLastSeen(twoHoursAgo, now), '2h ago');
});
