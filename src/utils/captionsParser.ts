import { TranscriptSegment } from '../types/editor';

function parseTimestampToSeconds(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const hours = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if ([hours, mins, secs].some(Number.isNaN)) return null;
    return Number((hours * 3600 + mins * 60 + secs).toFixed(2));
  }
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if ([mins, secs].some(Number.isNaN)) return null;
    return Number((mins * 60 + secs).toFixed(2));
  }
  return null;
}

function pickHighlightWords(text: string): string[] {
  const words = text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.replace(/[^a-zA-Z0-9]/g, '').length >= 5);
  if (words.length === 0) return [];
  return words.slice(0, 2);
}

export function parseCaptionFileContent(
  content: string,
  fileName: string
): TranscriptSegment[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';

  // Parse SRT / VTT cue blocks
  if (ext === 'srt' || ext === 'vtt' || normalized.includes('-->')) {
    const blocks = normalized
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    const parsed: TranscriptSegment[] = [];
    let counter = 0;

    for (const block of blocks) {
      if (block.startsWith('WEBVTT') || block.startsWith('NOTE')) continue;

      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
      if (timingLineIdx === -1) continue;

      const timingLine = lines[timingLineIdx];
      const [rawStart, rawEndWithSettings] = timingLine.split('-->');
      if (!rawStart || !rawEndWithSettings) continue;

      const rawEnd = rawEndWithSettings.trim().split(/\s+/)[0];
      const start = parseTimestampToSeconds(rawStart);
      const endRaw = parseTimestampToSeconds(rawEnd);
      if (start === null || endRaw === null) continue;

      const textLines = lines
        .slice(timingLineIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!textLines) continue;

      const end = Math.max(Number((start + 0.5).toFixed(2)), endRaw);
      counter += 1;
      parsed.push({
        id: `seg-file-${Date.now()}-${counter}`,
        start,
        end,
        speaker: 'Speaker 1',
        text: textLines,
        highlightWords: pickHighlightWords(textLines),
      });
    }

    if (parsed.length > 0) {
      return parsed;
    }
  }

  // Fallback for .txt or plain lines: split into sequential 2.5s caption segments
  const plainLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let cursor = 0;
  return plainLines.map((line, idx) => {
    const wordCount = line.split(/\s+/).length;
    const duration = Math.max(2, Math.min(5, Number((wordCount * 0.45).toFixed(2))));
    const start = Number(cursor.toFixed(2));
    const end = Number((start + duration).toFixed(2));
    cursor = end;
    return {
      id: `seg-txt-${Date.now()}-${idx + 1}`,
      start,
      end,
      speaker: 'Speaker 1',
      text: line,
      highlightWords: pickHighlightWords(line),
    };
  });
}

export function formatSrtTimestamp(seconds: number): string {
  const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;

  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export interface WhisperChunk {
  text: string;
  timestamp: [number | null, number | null];
}

export interface GroupedCaptionCue {
  text: string;
  start: number;
  end: number;
}

const PHANTOM_HALLUCINATION_REGEX =
  /^(?:\[?\s*(?:blank_audio|silence|music|applause|laughter|inaudible|no audio)\s*\]?|\(?\s*(?:music|applause|laughter|silence)\s*\)?|thanks?\s+for\s+watching[.!]?|subtitles\s+by\b.*|amara\.org)$/i;

const PURE_PUNCTUATION_REGEX = /^[.,?!;:…\-—"'()\[\]]+$/;
const TERMINAL_PUNCTUATION_REGEX = /[.,?!]["')\]]*$/;

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseRepeatedClauses(rawText: string): string {
  const cleaned = rawText
    .replace(/\[[^\]]*\]|\([^)]*\)/g, (match) =>
      PHANTOM_HALLUCINATION_REGEX.test(match) ? ' ' : match
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  // Collapse identical repeated sentences/clauses inside a single chunk (e.g. "X, but X.")
  const words = cleaned.split(/\s+/);
  if (words.length >= 8) {
    for (let phraseLen = Math.floor(words.length / 2); phraseLen >= 4; phraseLen--) {
      const firstHalf = words
        .slice(0, phraseLen)
        .join(' ')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '');
      const tailSlice = words
        .slice(phraseLen)
        .join(' ')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '');
      if (firstHalf.length >= 12 && tailSlice.includes(firstHalf)) {
        return words.slice(0, phraseLen).join(' ').replace(/[,;:\s]+$/, '.');
      }
    }
  }

  return cleaned;
}

export interface TimelineCaptionRange {
  start: number;
  end: number;
}

function findTimelineRangeIndex(
  start: number,
  end: number,
  ranges?: TimelineCaptionRange[]
): number {
  if (!ranges || ranges.length === 0) return 0;
  const mid = (start + Math.max(start, end)) / 2;
  for (let i = 0; i < ranges.length; i++) {
    if (mid >= ranges[i].start - 0.04 && mid <= ranges[i].end + 0.04) {
      return i;
    }
  }
  // Fallback to nearest range
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ranges.length; i++) {
    const dist =
      mid < ranges[i].start
        ? ranges[i].start - mid
        : mid > ranges[i].end
        ? mid - ranges[i].end
        : 0;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Groups word-level `{ text, timestamp: [start, end] }` tokens into short
 * 2-to-4-word caption cues with non-overlapping, strictly increasing timestamps.
 */
export function groupWordsIntoCaptions(
  wordChunks: WhisperChunk[],
  maxWords = 3,
  maxDuration = 1.8,
  activeRanges?: TimelineCaptionRange[]
): GroupedCaptionCue[] {
  const normalizedWords: Array<{
    text: string;
    start: number;
    end: number;
    rangeIdx: number;
  }> = [];
  let lastValidEnd = 0;

  for (const raw of wordChunks) {
    const cleaned = collapseRepeatedClauses(raw.text);
    if (!cleaned || PHANTOM_HALLUCINATION_REGEX.test(cleaned)) continue;

    const [rawStart, rawEnd] = raw.timestamp ?? [null, null];
    const start =
      typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart >= 0
        ? rawStart
        : lastValidEnd;
    const end =
      typeof rawEnd === 'number' && Number.isFinite(rawEnd) && rawEnd >= start
        ? rawEnd
        : start;

    // Attach standalone punctuation tokens onto the preceding word instead of making a separate cue
    if (PURE_PUNCTUATION_REGEX.test(cleaned)) {
      if (normalizedWords.length > 0 && /^[.,?!;:…]+$/.test(cleaned)) {
        const prev = normalizedWords[normalizedWords.length - 1];
        prev.text = `${prev.text}${cleaned}`;
        prev.end = Math.max(prev.end, end);
      }
      lastValidEnd = Math.max(lastValidEnd, end);
      continue;
    }

    const rangeIdx = findTimelineRangeIndex(start, end, activeRanges);
    const range = activeRanges?.[rangeIdx];
    const clampedStart = range
      ? Math.max(range.start, Math.min(range.end - 0.05, start))
      : start;
    const clampedEnd = range
      ? Math.max(clampedStart, Math.min(range.end, end))
      : end;

    normalizedWords.push({
      text: cleaned,
      start: clampedStart,
      end: clampedEnd,
      rangeIdx,
    });
    lastValidEnd = Math.max(lastValidEnd, clampedEnd);
  }

  if (normalizedWords.length === 0) return [];

  const rawCues: Array<{
    words: string[];
    start: number;
    end: number;
    rangeIdx: number;
  }> = [];
  let currentCue: {
    words: string[];
    start: number;
    end: number;
    rangeIdx: number;
  } | null = null;

  for (const word of normalizedWords) {
    const wordCount = word.text.split(/\s+/).filter(Boolean).length;
    const wordEnd = Math.max(word.end, word.start);

    if (!currentCue) {
      currentCue = {
        words: [word.text],
        start: word.start,
        end: wordEnd,
        rangeIdx: word.rangeIdx,
      };
    } else {
      const currentWordCount = currentCue.words
        .join(' ')
        .split(/\s+/)
        .filter(Boolean).length;
      const pauseGap = word.start - currentCue.end;
      const candidateDuration = wordEnd - currentCue.start;
      const crossedCutBoundary = word.rangeIdx !== currentCue.rangeIdx;

      const shouldStartNewCue =
        crossedCutBoundary ||
        currentWordCount >= maxWords ||
        currentWordCount + wordCount > maxWords ||
        candidateDuration > maxDuration ||
        pauseGap > 0.35;

      if (shouldStartNewCue) {
        rawCues.push(currentCue);
        currentCue = {
          words: [word.text],
          start: word.start,
          end: wordEnd,
          rangeIdx: word.rangeIdx,
        };
      } else {
        currentCue.words.push(word.text);
        currentCue.end = Math.max(currentCue.end, wordEnd);
      }
    }

    // End the cue immediately after sentence/clause punctuation (., ?, !, or ,)
    if (TERMINAL_PUNCTUATION_REGEX.test(word.text)) {
      rawCues.push(currentCue);
      currentCue = null;
    }
  }

  if (currentCue) {
    rawCues.push(currentCue);
  }

  // Sanitize grouped cues: strictly increasing, non-overlapping, clamped to next cue's start & clip range
  const grouped: GroupedCaptionCue[] = [];
  let prevEnd = 0;
  let lastNorm = '';

  for (let i = 0; i < rawCues.length; i++) {
    const cue = rawCues[i];
    const text = cue.words.join(' ').replace(/\s+/g, ' ').trim();
    if (!text || PHANTOM_HALLUCINATION_REGEX.test(text)) continue;

    const norm = normalizeForComparison(text);
    if (!norm) continue;
    if (norm === lastNorm && norm.split(' ').length >= 2) {
      continue;
    }

    const range = activeRanges?.[cue.rangeIdx];
    const rangeStart = range ? range.start : 0;
    const rangeEnd = range ? range.end : Number.POSITIVE_INFINITY;

    const start = Number(Math.max(prevEnd, rangeStart, cue.start).toFixed(2));
    if (start >= rangeEnd - 0.04) continue;

    const nextStartRaw = rawCues[i + 1]?.start;
    const hasValidNextStart =
      typeof nextStartRaw === 'number' &&
      Number.isFinite(nextStartRaw) &&
      nextStartRaw > start;

    let end = cue.end;
    if (end <= start) {
      const estimated = Math.max(0.3, Math.min(1.2, text.split(/\s+/).length * 0.28));
      end = start + estimated;
    }

    if (hasValidNextStart) {
      end = Math.min(end, nextStartRaw);
    }
    end = Math.min(end, rangeEnd);

    // Always guarantee end is strictly greater than start without overlapping nextStartRaw or rangeEnd
    const maxCap = Math.min(
      hasValidNextStart ? nextStartRaw : Number.POSITIVE_INFINITY,
      rangeEnd
    );
    const minEnd = Math.min(maxCap, start + 0.18);
    const safeEnd = Number(
      Math.min(maxCap, Math.max(start + 0.05, Math.max(minEnd, end))).toFixed(2)
    );

    if (safeEnd <= start) continue;

    prevEnd = safeEnd;
    lastNorm = norm;
    grouped.push({
      text,
      start,
      end: safeEnd,
    });
  }

  return grouped;
}

export function buildSrtFromChunks(
  chunks: WhisperChunk[],
  fallbackText?: string,
  audioDuration?: number,
  maxWords = 3,
  activeRanges?: TimelineCaptionRange[]
): { srtText: string; segments: TranscriptSegment[] } {
  const safeMaxWords = Math.min(8, Math.max(1, Math.round(maxWords)));
  const scaledMaxDuration = Number(
    Math.max(1.2, Math.min(3.2, safeMaxWords * 0.6)).toFixed(2)
  );
  const maxAllowedDuration =
    typeof audioDuration === 'number' &&
    Number.isFinite(audioDuration) &&
    audioDuration > 0
      ? audioDuration
      : null;

  let cues = groupWordsIntoCaptions(
    chunks,
    safeMaxWords,
    scaledMaxDuration,
    activeRanges
  );

  if (cues.length === 0 && fallbackText && fallbackText.trim()) {
    const clean = collapseRepeatedClauses(fallbackText);
    if (clean && !PHANTOM_HALLUCINATION_REGEX.test(clean)) {
      const words = clean.split(/\s+/).filter(Boolean);
      const fallbackStart = activeRanges?.[0]?.start ?? 0;
      const fallbackEndLimit =
        activeRanges?.[0]?.end ?? audioDuration ?? 4;
      const totalSpan = Math.max(
        0.8,
        Math.min(
          fallbackEndLimit - fallbackStart,
          Math.max(1.5, words.length * 0.35)
        )
      );
      const perWord = totalSpan / Math.max(1, words.length);
      const syntheticWordChunks: WhisperChunk[] = words.map((w, idx) => ({
        text: w,
        timestamp: [
          Number((fallbackStart + idx * perWord).toFixed(2)),
          Number((fallbackStart + (idx + 1) * perWord).toFixed(2)),
        ],
      }));
      cues = groupWordsIntoCaptions(
        syntheticWordChunks,
        safeMaxWords,
        scaledMaxDuration,
        activeRanges
      );
    }
  }

  const segments: TranscriptSegment[] = [];
  const srtBlocks: string[] = [];
  let prevEnd = 0;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const start = Number(Math.max(prevEnd, cue.start).toFixed(2));

    if (maxAllowedDuration !== null && start >= maxAllowedDuration - 0.1) {
      break;
    }

    const nextCueStart = cues[i + 1]?.start;
    let end = cue.end;
    if (
      typeof nextCueStart === 'number' &&
      Number.isFinite(nextCueStart) &&
      nextCueStart > start
    ) {
      end = Math.min(end, nextCueStart);
    }
    if (maxAllowedDuration !== null) {
      end = Math.min(end, maxAllowedDuration);
    }

    const safeEnd = Number(Math.max(start + 0.05, end).toFixed(2));
    if (safeEnd <= start) continue;

    prevEnd = safeEnd;
    const index = segments.length + 1;

    segments.push({
      id: `seg-asr-${Date.now()}-${index}`,
      start,
      end: safeEnd,
      speaker: 'Speaker 1',
      text: cue.text,
      highlightWords: pickHighlightWords(cue.text),
    });

    srtBlocks.push(
      `${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(safeEnd)}\n${cue.text}`
    );
  }

  return {
    srtText: srtBlocks.length > 0 ? `${srtBlocks.join('\n\n')}\n` : '',
    segments,
  };
}

/**
 * Splits or groups existing transcript segments proportionally so each caption
 * contains at most `maxWords` words while preserving original timeline timings.
 */
export function regroupSegmentsByWordCount(
  sourceSegments: TranscriptSegment[],
  maxWords: number
): TranscriptSegment[] {
  const safeMaxWords = Math.min(8, Math.max(1, Math.round(maxWords)));
  const syntheticWordChunks: Array<{
    text: string;
    start: number;
    end: number;
    speaker: string;
    emoji?: string;
  }> = [];

  for (const seg of sourceSegments) {
    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const dur = Math.max(0.15, seg.end - seg.start);
    const step = dur / words.length;

    words.forEach((word, idx) => {
      syntheticWordChunks.push({
        text: word,
        start: Number((seg.start + idx * step).toFixed(2)),
        end: Number((seg.start + (idx + 1) * step).toFixed(2)),
        speaker: seg.speaker,
        emoji: seg.emoji,
      });
    });
  }

  if (syntheticWordChunks.length === 0) return [];

  const result: TranscriptSegment[] = [];
  let bucket: typeof syntheticWordChunks = [];
  let prevEnd = 0;

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const text = bucket.map((b) => b.text).join(' ');
    const start = Number(Math.max(prevEnd, bucket[0].start).toFixed(2));
    const end = Number(
      Math.max(start + 0.1, bucket[bucket.length - 1].end).toFixed(2)
    );
    prevEnd = end;
    const idx = result.length + 1;
    result.push({
      id: `seg-re-${Date.now()}-${idx}`,
      start,
      end,
      speaker: bucket[0].speaker,
      text,
      highlightWords: pickHighlightWords(text),
      emoji: bucket[0].emoji,
    });
    bucket = [];
  };

  for (const item of syntheticWordChunks) {
    if (bucket.length > 0) {
      const gap = item.start - bucket[bucket.length - 1].end;
      if (bucket.length >= safeMaxWords || gap > 0.35) {
        flushBucket();
      }
    }
    bucket.push(item);
    if (TERMINAL_PUNCTUATION_REGEX.test(item.text)) {
      flushBucket();
    }
  }
  flushBucket();

  return result;
}

/**
 * Evenly distributes caption words across `linesPerCaption` (1, 2, or 3) lines.
 */
export function splitWordsIntoLines(
  words: string[],
  linesPerCaption: 1 | 2 | 3
): string[][] {
  if (words.length <= 1 || linesPerCaption <= 1) {
    return words.length > 0 ? [words] : [];
  }

  const targetLines = Math.min(linesPerCaption, words.length);
  const lines: string[][] = [];
  let cursor = 0;

  for (let lineIdx = 0; lineIdx < targetLines; lineIdx++) {
    const remainingWords = words.length - cursor;
    const remainingLines = targetLines - lineIdx;
    const take = Math.ceil(remainingWords / remainingLines);
    lines.push(words.slice(cursor, cursor + take));
    cursor += take;
  }

  return lines;
}
