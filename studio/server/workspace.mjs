import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_ROOT } from './store.mjs';

function parseTimeRange(str) {
  // e.g. "0:00–0:15" or "0:00-0:15"
  const m = str.match(/(\d+):(\d+)\s*[–-]\s*(\d+):(\d+)/);
  if (!m) return { start: 0, end: 15 };
  return {
    start: parseInt(m[1], 10) * 60 + parseInt(m[2], 10),
    end: parseInt(m[3], 10) * 60 + parseInt(m[4], 10)
  };
}

function extractBulletSection(sectionText, headingPattern) {
  const idx = sectionText.search(headingPattern);
  if (idx === -1) return '';
  const after = sectionText.slice(idx);
  const lines = after.split(/\r?\n/).slice(1);
  const out = [];
  for (const line of lines) {
    if (/^\s*-\s+\*\*/.test(line) || /^##\s+/.test(line) || /^---/.test(line)) break;
    out.push(line.replace(/^\s*-\s+/, '').replace(/`/g, ''));
  }
  return out.join('\n').trim();
}

function extractBlockquote(sectionText, headingPattern) {
  const idx = sectionText.search(headingPattern);
  if (idx === -1) return '';
  const after = sectionText.slice(idx);
  const lines = after.split(/\r?\n/).slice(1);
  const quoteLines = [];
  let started = false;
  for (const line of lines) {
    if (line.trim().startsWith('>')) {
      started = true;
      quoteLines.push(line.replace(/^\s*>\s?/, ''));
    } else if (started && line.trim() === '') {
      break;
    } else if (started && !line.trim().startsWith('>')) {
      break;
    }
  }
  return quoteLines.join('\n').trim();
}

function extractDialogueLines(videoPrompt, clipOffsetSec = 0) {
  if (!videoPrompt) return [];
  const results = [];
  // Split both by newlines and before inline [mm:ss–mm:ss] timestamps
  const segments = videoPrompt
    .split(/\r?\n|(?=\[\d+:\d+\s*[–-]\s*\d+:\d+\])/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const line of segments) {
    const timeMatch = line.match(/\[(\d+:\d+\s*[–-]\s*\d+:\d+)\]/);
    if (!timeMatch) continue;
    const range = parseTimeRange(timeMatch[1]);
    // Match Japanese quote 「...」 and optional English ("...")
    const jpMatch = line.match(/「([^」]+)」/);
    const enMatch = line.match(/\("([^"]+)"\)/);
    if (jpMatch || enMatch) {
      // Find speaker name right before 「
      let speaker = '';
      if (jpMatch) {
        const beforeQuote = line.slice(0, line.indexOf('「'));
        const spMatch = beforeQuote.match(/([A-Za-z][A-Za-z\s.'-]+?)(?:\s+[a-z\s]+)?:\s*$/);
        if (spMatch) speaker = spMatch[1].trim();
      }
      results.push({
        localStart: range.start,
        localEnd: range.end,
        start: clipOffsetSec + range.start,
        end: clipOffsetSec + range.end,
        speaker: speaker || 'Cast',
        jp: jpMatch ? jpMatch[1].trim() : '',
        en: enMatch ? enMatch[1].trim() : ''
      });
    }
  }
  return results;
}

export function scanWorkspace() {
  const rootFiles = fs.existsSync(WORKSPACE_ROOT) ? fs.readdirSync(WORKSPACE_ROOT) : [];
  const segFiles = rootFiles
    .filter((f) => /\.md$/i.test(f) && /ep\d+/i.test(f))
    .sort();

  const episodesMap = new Map();

  for (const fileName of segFiles) {
    const fullPath = path.join(WORKSPACE_ROOT, fileName);
    const content = fs.readFileSync(fullPath, 'utf8');
    const epMatch = fileName.match(/(ep\d+)/i);
    const segMatch = fileName.match(/seg(\d+)([a-z]*)/i);
    const episodeCode = epMatch ? epMatch[1].toLowerCase() : 'ep01';
    const segNumber = segMatch ? parseInt(segMatch[1], 10) : 1;
    const segSuffix = segMatch && segMatch[2] ? segMatch[2].toLowerCase() : '';
    const segLabel = segMatch ? `${segNumber}${segSuffix}` : '1';
    const segOrder = segNumber * 100 + (segSuffix ? segSuffix.charCodeAt(0) - 96 : 0);

    const epTitleMatch = content.match(/\*\*Episode:\*\*\s*(.+)/);
    const segDescMatch = content.match(/\*\*Segment:\*\*\s*(.+)/);
    const headerMatch = content.match(/^#\s+(.+)/m);

    if (!episodesMap.has(episodeCode)) {
      let cleanTitle = epTitleMatch ? epTitleMatch[1].trim() : `Episode ${episodeCode.replace(/\D/g, '')}`;
      cleanTitle = cleanTitle.replace(/^Ep\s*\d+\s*[—-]\s*/i, '').replace(/\*/g, '').trim();
      episodesMap.set(episodeCode, {
        episodeCode,
        title: cleanTitle,
        summary: segDescMatch ? segDescMatch[1].replace(/`/g, '').trim() : '',
        segments: [],
        clipFiles: []
      });
    }

    const epObj = episodesMap.get(episodeCode);

    // Parse required refs
    const refsSection = content.match(/## Required Named Reference Sheets[\s\S]*?(?=\n---|\n## )/);
    const requiredRefs = [];
    if (refsSection) {
      for (const line of refsSection[0].split(/\r?\n/)) {
        const m = line.match(/^\s*-\s+`?([^`]+)`?/);
        if (m) requiredRefs.push(m[1].trim());
      }
    }

    // Split by ## Clip XX or ## Shot XX (including sub-segment shots like Shot 12B-1)
    const clipRegex = /^##\s+(?:Clip|Shot)\s+(\d+(?:[A-Za-z]+-\d+)?)\s*\(([^)]+)\)\s*[—-]\s*(.+)$/gm;
    const matches = [...content.matchAll(clipRegex)];
    const clips = [];

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const rawClipLabel = m[1].trim();
      const clipNum = parseInt(rawClipLabel, 10);
      const timeRangeStr = m[2].trim();
      const clipTitle = m[3].trim();
      const startIdx = m.index;
      const endIdx = i + 1 < matches.length ? matches[i + 1].index : content.length;
      const body = content.slice(startIdx, endIdx);

      const storyboardPrompt =
        extractBlockquote(body, /###\s+(?:Numbered\s+)?Storyboard(?:\s+Sheet)?/i) ||
        extractBulletSection(body, /^\s*-\s+\*\*Storyboard/im);
      const videoPrompt =
        extractBlockquote(body, /###\s+Omni\s+1\.[12]\s+Flash\s+Video(?:\s+Prompt)?/i) ||
        extractBulletSection(body, /^\s*-\s+\*\*Omni\s+1\.[12]\s+Flash/im);
      const globalOffsetSec = parseTimeRange(timeRangeStr).start;
      const dialogues = extractDialogueLines(videoPrompt, globalOffsetSec);

      clips.push({
        key: `${episodeCode}-seg${segLabel}-clip${rawClipLabel.padStart(2, '0')}`,
        clipNumber: clipNum,
        rawClipLabel,
        timeRange: timeRangeStr,
        title: clipTitle,
        storyboardPrompt,
        videoPrompt,
        dialogues
      });
    }

    epObj.segments.push({
      segmentNumber: segNumber,
      segmentLabel: segLabel,
      segOrder,
      fileName,
      header: headerMatch ? headerMatch[1].trim() : fileName,
      description: segDescMatch ? segDescMatch[1].replace(/`/g, '').trim() : '',
      requiredRefs,
      clips
    });
  }

  // Scan episodes/<ep>/clips directories
  const episodesDir = path.join(WORKSPACE_ROOT, 'episodes');
  if (fs.existsSync(episodesDir)) {
    for (const epFolder of fs.readdirSync(episodesDir)) {
      const epPath = path.join(episodesDir, epFolder);
      if (!fs.statSync(epPath).isDirectory()) continue;
      const clipsDir = path.join(epPath, 'clips');
      const code = epFolder.toLowerCase();
      if (!episodesMap.has(code)) {
        episodesMap.set(code, {
          episodeCode: code,
          title: `Episode ${code.replace(/\D/g, '') || code}`,
          summary: '',
          segments: [],
          clipFiles: []
        });
      }
      if (fs.existsSync(clipsDir)) {
        const files = fs
          .readdirSync(clipsDir)
          .filter((f) => /\.(mp4|mov|webm|mkv)$/i.test(f))
          .sort();
        episodesMap.get(code).clipFiles = files.map((f) => ({
          name: f,
          relativePath: path.join('episodes', epFolder, 'clips', f).replace(/\\/g, '/'),
          fullPath: path.join(clipsDir, f)
        }));
      }
    }
  }

  // Sort segments in narrative order (including b-segments like seg3b) and assign sequential clipNumber 1..N
  const episodes = [...episodesMap.values()].map((ep) => {
    const sortedSegs = ep.segments.sort((a, b) => (a.segOrder ?? a.segmentNumber * 100) - (b.segOrder ?? b.segmentNumber * 100));
    let seqClipNum = 1;
    for (const seg of sortedSegs) {
      for (const clip of seg.clips) {
        clip.clipNumber = seqClipNum++;
      }
    }
    return {
      ...ep,
      segments: sortedSegs
    };
  });

  // Scan references/
  const referencesDir = path.join(WORKSPACE_ROOT, 'references');
  const referenceImages = [];
  let seriesBibleExcerpt = '';
  if (fs.existsSync(referencesDir)) {
    for (const f of fs.readdirSync(referencesDir)) {
      const full = path.join(referencesDir, f);
      if (/\.(jpg|jpeg|png|webp)$/i.test(f)) {
        referenceImages.push({
          name: f,
          url: `/references/${encodeURIComponent(f)}`,
          size: fs.statSync(full).size
        });
      }
    }
    const biblePath = path.join(referencesDir, 'series-bible.md');
    if (fs.existsSync(biblePath)) {
      seriesBibleExcerpt = fs.readFileSync(biblePath, 'utf8');
    }
  }

  return {
    workspaceName: path.basename(WORKSPACE_ROOT),
    workspacePath: WORKSPACE_ROOT,
    episodes,
    referenceImages,
    seriesBibleExcerpt
  };
}
