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
