/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTimestampToSeconds,
  formatTimestamp,
  formatSrtTimestamp,
  normalizeCues,
  getActiveCueIndex,
  estimateSpeechSeconds,
  getCuePacingStatus,
  exportToSrt,
  exportToMarkdown,
  exportToSpokenText,
} from './voiceoverScript';

test('parseTimestampToSeconds parses MM:SS.d, HH:MM:SS.d, and numeric strings', () => {
  assert.equal(parseTimestampToSeconds('00:00.0'), 0);
  assert.equal(parseTimestampToSeconds('00:03.5'), 3.5);
  assert.equal(parseTimestampToSeconds('01:15.2'), 75.2);
  assert.equal(parseTimestampToSeconds('01:02:03.5'), 3723.5);
  assert.equal(parseTimestampToSeconds('12.4'), 12.4);
  assert.equal(parseTimestampToSeconds('invalid'), 0);
});

test('formatTimestamp and formatSrtTimestamp produce zero-padded tabular strings', () => {
  assert.equal(formatTimestamp(0), '00:00.0');
  assert.equal(formatTimestamp(3.54), '00:03.5');
  assert.equal(formatTimestamp(65, false), '01:05');
  assert.equal(formatSrtTimestamp(3.5), '00:00:03,500');
  assert.equal(formatSrtTimestamp(3661.25), '01:01:01,250');
});

test('normalizeCues sorts chronologically, fills missing fields, and skips empty lines', () => {
  const normalized = normalizeCues([
    { startTime: '00:05.0', endTime: '00:08.0', visualCut: 'Wide desk', spokenLine: 'Second beat.' },
    { startTime: '00:00.0', endTime: '00:00.0', visualCut: 'Morning light', spokenLine: 'First beat.' },
    { startTime: '00:09.0', endTime: '00:10.0', visualCut: 'Empty', spokenLine: '   ' },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].spokenLine, 'First beat.');
  assert.equal(normalized[0].startSeconds, 0);
  assert.equal(normalized[0].endSeconds, 2);
  assert.equal(normalized[1].spokenLine, 'Second beat.');
  assert.equal(normalized[1].startTime, '00:05.0');
});

test('getActiveCueIndex matches exact cue windows', () => {
  const cues = normalizeCues([
    { startSeconds: 0, endSeconds: 2.5, spokenLine: 'Beat one.' },
    { startSeconds: 2.5, endSeconds: 5.0, spokenLine: 'Beat two.' },
    { startSeconds: 6.0, endSeconds: 9.0, spokenLine: 'Beat three.' },
  ]);

  assert.equal(getActiveCueIndex(cues, 0), 0);
  assert.equal(getActiveCueIndex(cues, 2.4), 0);
  assert.equal(getActiveCueIndex(cues, 2.5), 1);
  assert.equal(getActiveCueIndex(cues, 5.5), -1);
  assert.equal(getActiveCueIndex(cues, 9.0), 2);
});

test('getCuePacingStatus flags tight vs well-paced lines', () => {
  const fastFit = getCuePacingStatus({
    id: '1',
    startTime: '00:00.0',
    endTime: '00:04.0',
    startSeconds: 0,
    endSeconds: 4,
    visualCut: 'Cut 1',
    spokenLine: 'Start simple. Breathe in.',
    pauseAfter: '0.4s beat',
  });
  assert.equal(fastFit.status, 'fit');

  const tightLine =
    'This sentence is way too long to speak comfortably inside a tiny two-second visual cut without rushing.';
  const tight = getCuePacingStatus({
    id: '2',
    startTime: '00:00.0',
    endTime: '00:02.0',
    startSeconds: 0,
    endSeconds: 2,
    visualCut: 'Quick cut',
    spokenLine: tightLine,
    pauseAfter: 'None',
  });
  assert.equal(tight.status, 'tight');
  assert.ok(estimateSpeechSeconds(tightLine) > 2.4);
});

test('exporters format SRT, Markdown, and spoken text accurately', () => {
  const cues = normalizeCues([
    { startSeconds: 0, endSeconds: 2.5, visualCut: 'Close up', spokenLine: 'Morning starts here.', pauseAfter: '0.3s beat' },
    { startSeconds: 2.5, endSeconds: 5.0, visualCut: 'Pour', spokenLine: 'Slow and steady.', pauseAfter: 'Hold' },
  ]);

  const srt = exportToSrt(cues);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:02,500\nMorning starts here\./);
  assert.match(srt, /2\n00:00:02,500 --> 00:00:05,000\nSlow and steady\./);

  const md = exportToMarkdown({
    title: 'Espresso Ritual',
    summary: 'Calm morning sequence.',
    recommendedVoice: 'Charon',
    voiceDirection: 'Warm and unhurried',
    cues,
  });
  assert.match(md, /# Espresso Ritual/);
  assert.match(md, /\*\*Recommended Voice:\*\* Charon/);
  assert.match(md, /`00:00\.0 – 00:02\.5` · Close up/);

  assert.equal(exportToSpokenText(cues), 'Morning starts here. ... Slow and steady.');
});

test('formatFileSize and validateVideoFile enforce the 2 GB limit accurately', async () => {
  const { MAX_VIDEO_UPLOAD_BYTES, formatFileSize, validateVideoFile } = await import('./voiceoverScript');

  assert.equal(MAX_VIDEO_UPLOAD_BYTES, 2 * 1024 * 1024 * 1024);
  assert.equal(formatFileSize(500), '500 B');
  assert.equal(formatFileSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatFileSize(1.5 * 1024 * 1024 * 1024), '1.50 GB');

  assert.equal(validateVideoFile({ size: MAX_VIDEO_UPLOAD_BYTES, type: 'video/mp4', name: 'clip.mp4' }), null);
  assert.equal(validateVideoFile({ size: 1024, type: '', name: 'clip.mov' }), null);
  assert.match(
    validateVideoFile({ size: MAX_VIDEO_UPLOAD_BYTES + 1, type: 'video/mp4', name: 'huge.mp4' }) || '',
    /2 GB/
  );
  assert.match(
    validateVideoFile({ size: 1024, type: 'image/png', name: 'pic.png' }) || '',
    /valid video file/
  );
});

