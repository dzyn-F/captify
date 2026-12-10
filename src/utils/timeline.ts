export interface TimeRange {
  id: string;
  start: number;
  end: number;
}

const OVERLAP_EPSILON = 0.001;

/**
 * Resolves a non-overlapping start time for a clip of `duration` placed at `desiredStart`.
 * If placing `[desiredStart, desiredStart + duration]` would overlap any other clip in
 * `existingClips`, the start time is pushed and snapped to the end of the overlapped clip
 * (cascading forward until no overlap remains).
 */
export function resolveNonOverlappingStart(
  desiredStart: number,
  duration: number,
  existingClips: TimeRange[],
  excludeId?: string
): number {
  let candidateStart = Math.max(0, Number(desiredStart.toFixed(2)));
  const safeDuration = Math.max(0.25, duration);

  const others = existingClips
    .filter((clip) => clip.id !== excludeId)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  for (const other of others) {
    const candidateEnd = candidateStart + safeDuration;
    if (
      candidateStart < other.end - OVERLAP_EPSILON &&
      candidateEnd > other.start + OVERLAP_EPSILON
    ) {
      candidateStart = Number(other.end.toFixed(2));
    }
  }

  return Number(Math.max(0, candidateStart).toFixed(2));
}
