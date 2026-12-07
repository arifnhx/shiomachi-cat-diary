import type { TimelineState, TransitionConfig, VideoClip } from '../types';

export interface PlacedVideoClip {
  clip: VideoClip;
  index: number;
  start: number;
  end: number;
  duration: number;
  transitionOut?: TransitionConfig;
}

export function getClipDuration(clip: VideoClip): number {
  const raw = Math.max(0.1, (clip.trimEnd || clip.sourceDuration || 5) - (clip.trimStart || 0));
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  return raw / speed;
}

export function computePlacedVideoClips(timeline: TimelineState): {
  placed: PlacedVideoClip[];
  totalDuration: number;
} {
  const placed: PlacedVideoClip[] = [];
  let cursor = 0;

  for (let i = 0; i < timeline.videoClips.length; i++) {
    const clip = timeline.videoClips[i];
    const duration = getClipDuration(clip);
    const start = cursor;
    const end = start + duration;
    const nextExists = i < timeline.videoClips.length - 1;
    const tr = nextExists ? timeline.transitions[clip.id] : undefined;
    const validTr = tr && tr.type !== 'none' && tr.duration > 0.05 ? tr : undefined;

    placed.push({
      clip,
      index: i,
      start,
      end,
      duration,
      transitionOut: validTr
    });

    if (validTr) {
      const nextDur = getClipDuration(timeline.videoClips[i + 1]);
      const overlap = Math.min(validTr.duration, duration * 0.45, nextDur * 0.45);
      cursor = end - overlap;
    } else {
      cursor = end;
    }
  }

  let total = placed.length > 0 ? placed[placed.length - 1].end : 0;
  for (const ov of timeline.overlays) total = Math.max(total, ov.end);
  for (const cap of timeline.captions) total = Math.max(total, cap.end);
  for (const ac of timeline.audioClips) {
    const dur = Math.max(0.1, (ac.trimEnd || ac.sourceDuration) - (ac.trimStart || 0));
    total = Math.max(total, (ac.start || 0) + dur);
  }

  return { placed, totalDuration: Math.max(total, 0) };
}

export function formatTimecode(seconds: number, fps = 30): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const frames = Math.floor((s - Math.floor(s)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function formatShortSec(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

export function buildCssFilter(filters?: VideoClip['filters']): string {
  if (!filters) return 'none';
  const parts: string[] = [];
  const b = 1 + (filters.brightness || 0);
  const c = filters.contrast ?? 1;
  const s = filters.saturation ?? 1;
  if (Math.abs(b - 1) > 0.01) parts.push(`brightness(${b.toFixed(2)})`);
  if (Math.abs(c - 1) > 0.01) parts.push(`contrast(${c.toFixed(2)})`);
  if (Math.abs(s - 1) > 0.01) parts.push(`saturate(${s.toFixed(2)})`);

  if (filters.preset === 'warm35mm') {
    parts.push('sepia(0.16) saturate(1.12) contrast(1.04)');
  } else if (filters.preset === 'vintage') {
    parts.push('sepia(0.65) contrast(1.08) brightness(0.96)');
  } else if (filters.preset === 'bw') {
    parts.push('grayscale(1) contrast(1.15)');
  } else if (filters.preset === 'cool') {
    parts.push('hue-rotate(12deg) saturate(0.92) contrast(1.05)');
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Ripple-sync captions and overlays whenever V1 videoClips or transitions change
 * (trim, split, delete, reorder, speed, or transition duration).
 * Keeps every caption & overlay locked to its exact video frame!
 */
export function rippleSyncTimeline(prev: TimelineState, next: TimelineState): TimelineState {
  if (prev.videoClips === next.videoClips && prev.transitions === next.transitions) {
    return next;
  }
  const { placed: oldPlaced } = computePlacedVideoClips(prev);
  const { placed: newPlaced } = computePlacedVideoClips(next);

  if (oldPlaced.length === 0) return next;

  const oldById = new Map(oldPlaced.map((p) => [p.clip.id, p]));
  const newById = new Map(newPlaced.map((p) => [p.clip.id, p]));

  // Map a timeline item (caption or overlay) from old timeline -> new timeline
  const remapRange = <T extends { start: number; end: number; clipId?: string }>(
    item: T
  ): T | null => {
    const mid = (item.start + item.end) / 2;
    let host = (item.clipId ? oldById.get(item.clipId) : undefined) ||
      oldPlaced.find((p) => mid >= p.start - 0.05 && mid <= p.end + 0.05);

    if (!host) {
      // Item sits past the end of all old clips: shift by total duration delta
      const oldEnd = oldPlaced[oldPlaced.length - 1].end;
      const newEnd = newPlaced.length > 0 ? newPlaced[newPlaced.length - 1].end : 0;
      const delta = newEnd - oldEnd;
      const ns = Math.max(0, Math.round((item.start + delta) * 100) / 100);
      const ne = Math.max(ns + 0.2, Math.round((item.end + delta) * 100) / 100);
      return { ...item, start: ns, end: ne };
    }

    // Source-media timestamps inside the host clip
    const oldSpeed = host.clip.speed || 1;
    const srcStart = host.clip.trimStart + (item.start - host.start) * oldSpeed;
    const srcEnd = host.clip.trimStart + (item.end - host.start) * oldSpeed;

    // Look for exact surviving clip OR a split sibling sharing the same mediaId that covers srcStart..srcEnd
    let target = newById.get(host.clip.id);
    if (
      !target ||
      srcEnd <= target.clip.trimStart + 0.05 ||
      srcStart >= target.clip.trimEnd - 0.05
    ) {
      // Check if a split sibling (same mediaId) now owns this source time range
      const sibling = newPlaced.find(
        (p) =>
          p.clip.mediaId === host!.clip.mediaId &&
          srcEnd > p.clip.trimStart + 0.05 &&
          srcStart < p.clip.trimEnd - 0.05
      );
      target = sibling;
    }

    // Host clip (or trimmed portion containing this item) was deleted -> remove item cleanly
    if (!target) {
      return null;
    }

    const clampedSrcStart = Math.max(target.clip.trimStart, srcStart);
    const clampedSrcEnd = Math.min(target.clip.trimEnd, srcEnd);
    if (clampedSrcEnd - clampedSrcStart < 0.15) {
      return null;
    }

    const newSpeed = target.clip.speed || 1;
    const newStart = target.start + (clampedSrcStart - target.clip.trimStart) / newSpeed;
    const newEnd = target.start + (clampedSrcEnd - target.clip.trimStart) / newSpeed;

    return {
      ...item,
      clipId: target.clip.id,
      start: Math.max(0, Math.round(newStart * 100) / 100),
      end: Math.max(0.2, Math.round(newEnd * 100) / 100)
    };
  };

  const nextCaptions = next.captions
    .map((c) => remapRange(c))
    .filter((c): c is NonNullable<typeof c> => c !== null);

  const nextOverlays = next.overlays
    .map((o) => remapRange(o))
    .filter((o): o is NonNullable<typeof o> => o !== null);

  return {
    ...next,
    captions: nextCaptions,
    overlays: nextOverlays
  };
}
