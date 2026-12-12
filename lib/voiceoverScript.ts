/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { VoiceoverCue, VoiceoverScriptResult } from '../types';

export const DEFAULT_VOICEOVER_PROMPT =
  'Watch this video with timestamps. Write a natural, conversational voiceover script timed to the exact visual cuts and action. Keep sentences punchy with natural pauses.';

export function parseTimestampToSeconds(ts: string | number | undefined): number {
  if (typeof ts === 'number') {
    return Number.isFinite(ts) && ts >= 0 ? ts : 0;
  }
  if (!ts || typeof ts !== 'string') return 0;

  const cleaned = ts.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    const val = parseFloat(cleaned);
    return Number.isFinite(val) && val >= 0 ? val : 0;
  }

  const parts = cleaned.split(':').map((p) => parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;

  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function formatTimestamp(seconds: number, includeTenths = true): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const minsStr = String(mins).padStart(2, '0');
  if (!includeTenths) {
    const wholeSecs = Math.floor(secs);
    return `${minsStr}:${String(wholeSecs).padStart(2, '0')}`;
  }
  const fixedSecs = secs.toFixed(1);
  const [whole, tenth] = fixedSecs.split('.');
  if (Number(whole) >= 60) {
    return `${String(mins + 1).padStart(2, '0')}:00.0`;
  }
  return `${minsStr}:${whole.padStart(2, '0')}.${tenth}`;
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function normalizeCues(rawCues: Array<Partial<VoiceoverCue>>): VoiceoverCue[] {
  return rawCues
    .map((cue, index) => {
      const startSeconds =
        typeof cue.startSeconds === 'number' && Number.isFinite(cue.startSeconds)
          ? Math.max(0, cue.startSeconds)
          : parseTimestampToSeconds(cue.startTime);

      const rawEnd =
        typeof cue.endSeconds === 'number' && Number.isFinite(cue.endSeconds)
          ? Math.max(0, cue.endSeconds)
          : parseTimestampToSeconds(cue.endTime);

      const endSeconds = rawEnd > startSeconds ? rawEnd : Number((startSeconds + 2.0).toFixed(1));

      return {
        id: cue.id || `cue-${index + 1}`,
        startSeconds: Number(startSeconds.toFixed(1)),
        endSeconds: Number(endSeconds.toFixed(1)),
        startTime: formatTimestamp(startSeconds, true),
        endTime: formatTimestamp(endSeconds, true),
        visualCut: (cue.visualCut || 'Visual transition').trim(),
        spokenLine: (cue.spokenLine || '').trim(),
        pauseAfter: (cue.pauseAfter || 'Natural beat').trim(),
      };
    })
    .filter((cue) => cue.spokenLine.length > 0)
    .sort((a, b) => a.startSeconds - b.startSeconds);
}

export function getActiveCueIndex(cues: VoiceoverCue[], currentTime: number): number {
  if (!cues.length || !Number.isFinite(currentTime) || currentTime < 0) return -1;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const isLast = i === cues.length - 1;
    if (currentTime >= cue.startSeconds && (currentTime < cue.endSeconds || (isLast && currentTime <= cue.endSeconds))) {
      return i;
    }
  }
  return -1;
}

export function estimateSpeechSeconds(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;

  const words = cleaned.split(/\s+/).filter(Boolean).length;
  // Natural conversational pace ~2.5 words/sec
  const baseSpeech = words / 2.5;
  const longPauses = (cleaned.match(/—|\.\.\.|\[beat\]|\[pause\]/gi) || []).length * 0.45;
  const sentenceBreaks = (cleaned.match(/[.!?]/g) || []).length * 0.25;

  return Number((baseSpeech + longPauses + sentenceBreaks).toFixed(1));
}

export function getCuePacingStatus(cue: VoiceoverCue): {
  status: 'fit' | 'tight' | 'short';
  estimatedSeconds: number;
  windowSeconds: number;
} {
  const windowSeconds = Number(Math.max(0.5, cue.endSeconds - cue.startSeconds).toFixed(1));
  const estimatedSeconds = estimateSpeechSeconds(cue.spokenLine);

  if (estimatedSeconds > windowSeconds + 0.4) {
    return { status: 'tight', estimatedSeconds, windowSeconds };
  }
  if (estimatedSeconds < windowSeconds * 0.4 && windowSeconds >= 2.5) {
    return { status: 'short', estimatedSeconds, windowSeconds };
  }
  return { status: 'fit', estimatedSeconds, windowSeconds };
}

export function exportToSrt(cues: VoiceoverCue[]): string {
  return cues
    .map((cue, idx) => {
      return `${idx + 1}\n${formatSrtTimestamp(cue.startSeconds)} --> ${formatSrtTimestamp(cue.endSeconds)}\n${cue.spokenLine}`;
    })
    .join('\n\n');
}

export function exportToMarkdown(script: VoiceoverScriptResult): string {
  const header = [
    `# ${script.title}`,
    '',
    script.summary,
    '',
    `**Recommended Voice:** ${script.recommendedVoice}`,
    `**Voice Direction:** ${script.voiceDirection}`,
    '',
    '## Timestamped Cue Sheet',
    '',
  ];

  const rows = script.cues.map((cue, idx) => {
    return [
      `### ${idx + 1}. \`${cue.startTime} – ${cue.endTime}\` · ${cue.visualCut}`,
      `${cue.spokenLine}`,
      `_Pause: ${cue.pauseAfter}_`,
      '',
    ].join('\n');
  });

  return [...header, ...rows].join('\n');
}

export function exportToSpokenText(cues: VoiceoverCue[]): string {
  return cues
    .map((cue) => cue.spokenLine.trim())
    .filter(Boolean)
    .join(' ... ');
}

export const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB per chunk (safe under 32 MB proxy limits)
export const CHUNKED_UPLOAD_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function validateVideoFile(file: { size: number; type?: string; name?: string }): string | null {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  const hasVideoExt = /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(name);
  if (!mime.startsWith('video/') && !hasVideoExt) {
    return 'Please choose a valid video file (MP4, WebM, or MOV).';
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'The selected video file is empty.';
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    return 'Video file exceeds the 2 GB upload limit.';
  }
  return null;
}

