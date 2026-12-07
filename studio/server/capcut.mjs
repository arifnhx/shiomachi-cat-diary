import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSrtSubtitles } from './ffmpeg.mjs';
import { EXPORTS_DIR, THUMBNAILS_DIR } from './store.mjs';

const US_PER_SEC = 1_000_000;

function uuidUpper() {
  return crypto.randomUUID().toUpperCase();
}

function toUs(seconds) {
  return Math.max(0, Math.round((Number(seconds) || 0) * US_PER_SEC));
}

function toForwardSlashes(p) {
  return String(p || '').replace(/\\/g, '/');
}

function hexToRgb01(hex, fallback = [1, 1, 1]) {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return fallback;
}

export function getDefaultCapCutDraftsRoot() {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft');
  }
  if (process.platform === 'darwin') {
    return path.join(
      os.homedir(),
      'Movies',
      'CapCut',
      'User Data',
      'Projects',
      'com.lveditor.draft'
    );
  }
  return null;
}

export function getCapCutStatus() {
  const root = getDefaultCapCutDraftsRoot();
  const detected = Boolean(root && fs.existsSync(root));
  return {
    detected,
    draftsRoot: root || '',
    platform: process.platform
  };
}

function sanitizeDraftName(name) {
  const cleaned = String(name || 'Shiomachi_Project')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Shiomachi_Project';
}

function parseResolution(resolution, aspectRatio) {
  if (resolution && /^\d+x\d+$/i.test(resolution)) {
    const [w, h] = resolution.toLowerCase().split('x').map(Number);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  if (aspectRatio === '9:16') return { width: 1080, height: 1920 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

function aspectRatioLabel(aspectRatio) {
  if (aspectRatio === '9:16') return '9:16';
  if (aspectRatio === '1:1') return '1:1';
  return '16:9';
}

function getClipDuration(clip) {
  const raw = Math.max(0.1, (clip.trimEnd || clip.sourceDuration || 5) - (clip.trimStart || 0));
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  return raw / speed;
}

/**
 * Compute placed video clips matching Studio's timelineMath.ts, then resolve
 * any transition overlaps so main-track segments are strictly contiguous and
 * non-overlapping while keeping every clip start & caption timestamp exact.
 */
function computeContiguousVideoClips(timeline) {
  const rawPlaced = [];
  let cursor = 0;
  const clips = timeline.videoClips || [];
  const transitions = timeline.transitions || {};

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const duration = getClipDuration(clip);
    const start = cursor;
    const end = start + duration;
    const nextExists = i < clips.length - 1;
    const tr = nextExists ? transitions[clip.id] : undefined;
    const validTr = tr && tr.type !== 'none' && tr.duration > 0.05 ? tr : undefined;

    rawPlaced.push({ clip, index: i, start, end, duration, transitionOut: validTr });

    if (validTr) {
      const nextDur = getClipDuration(clips[i + 1]);
      const overlap = Math.min(validTr.duration, duration * 0.45, nextDur * 0.45);
      cursor = end - overlap;
    } else {
      cursor = end;
    }
  }

  return rawPlaced.map((p, i) => {
    const next = rawPlaced[i + 1];
    const targetDuration = next ? Math.max(0.1, next.start - p.start) : p.duration;
    const speed = Math.max(0.25, Math.min(4, p.clip.speed || 1));
    const trimStart = Math.max(0, p.clip.trimStart || 0);
    const sourceDuration = Math.max(0.1, targetDuration * speed);
    return {
      ...p,
      targetStart: p.start,
      targetDuration,
      sourceStart: trimStart,
      sourceDuration,
      speed
    };
  });
}

/**
 * Pack timed items into non-overlapping lanes (tracks) so CapCut never has
 * overlapping segments on a single track.
 */
function packIntoLanes(items) {
  const sorted = [...items].sort((a, b) => a.startUs - b.startUs || a.endUs - b.endUs);
  const lanes = [];
  for (const item of sorted) {
    let placed = false;
    for (const lane of lanes) {
      const last = lane[lane.length - 1];
      if (item.startUs >= last.endUs) {
        lane.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lanes.push([item]);
    }
  }
  return lanes;
}

function createEmptyMaterials() {
  return {
    ai_generate_holders: [],
    ai_text_effects: [],
    ai_translates: [],
    audio_balances: [],
    audio_effects: [],
    audio_fades: [],
    audio_pannings: [],
    audio_pitch_shifts: [],
    audio_track_indexes: [],
    audios: [],
    beats: [],
    canvases: [],
    chromas: [],
    color_curves: [],
    common_mask: [],
    digital_human_model_dressing: [],
    digital_humans: [],
    drafts: [],
    effects: [],
    flowers: [],
    green_screens: [],
    handwrites: [],
    hsl: [],
    hsl_curves: [],
    images: [],
    log_color_wheels: [],
    loudnesses: [],
    manual_beautys: [],
    manual_deformations: [],
    material_animations: [],
    material_colors: [],
    multi_language_refs: [],
    placeholder_infos: [],
    placeholders: [],
    plugin_effects: [],
    primary_color_wheels: [],
    realtime_denoises: [],
    shapes: [],
    smart_crops: [],
    smart_relights: [],
    sound_channel_mappings: [],
    speeds: [],
    stickers: [],
    tail_leaders: [],
    text_templates: [],
    texts: [],
    time_marks: [],
    transitions: [],
    video_effects: [],
    video_radius: [],
    video_shadows: [],
    video_strokes: [],
    video_trackings: [],
    videos: [],
    vocal_beautifys: [],
    vocal_separations: []
  };
}

function createVideoMaterial({ id, fullPath, fileName, durationUs, width, height, hasAudio, isPhoto = false }) {
  return {
    aigc_history_id: '',
    aigc_item_id: '',
    aigc_type: 'none',
    audio_fade: null,
    beauty_body_auto_preset: null,
    beauty_body_preset_id: '',
    beauty_face_auto_preset: { name: '', preset_id: '', rate_map: '', scene: '' },
    beauty_face_auto_preset_infos: [],
    beauty_face_preset_infos: [],
    cartoon_path: '',
    category_id: '',
    category_name: 'local',
    check_flag: 62978047,
    content_feature_info: null,
    corner_pin: null,
    crop: {
      lower_left_x: 0,
      lower_left_y: 1,
      lower_right_x: 1,
      lower_right_y: 1,
      upper_left_x: 0,
      upper_left_y: 0,
      upper_right_x: 1,
      upper_right_y: 0
    },
    crop_ratio: 'free',
    crop_scale: 1,
    duration: durationUs,
    extra_type_option: 0,
    formula_id: '',
    freeze: null,
    has_audio: Boolean(hasAudio && !isPhoto),
    has_sound_separated: false,
    height: height || 1080,
    id,
    intensifies_audio_path: '',
    intensifies_path: '',
    is_ai_generate_content: false,
    is_copyright: false,
    is_set_beauty_mode: false,
    is_text_edit_overdub: false,
    is_unified_beauty_mode: false,
    is_video_copilot_aigc_content: false,
    live_photo_cover_path: '',
    live_photo_timestamp: -1,
    local_id: '',
    local_material_from: '',
    local_material_id: '',
    material_id: '',
    material_name: fileName,
    material_url: '',
    matting: {
      cloud_product_fps: 0,
      custom_matting_id: '',
      enable_matting_stroke: false,
      expansion: 0,
      feather: 0,
      flag: 0,
      has_use_quick_brush: false,
      has_use_quick_eraser: false,
      interactiveTime: [],
      is_clould: false,
      mask_video_path: '',
      path: '',
      reverse: false,
      strokes: []
    },
    media_path: '',
    multi_camera_info: null,
    object_locked: null,
    origin_material_id: '',
    path: toForwardSlashes(fullPath),
    picture_from: 'none',
    picture_set_category_id: '',
    picture_set_category_name: '',
    pre_applied_vip_materials: [],
    request_id: '',
    reverse_intensifies_path: '',
    reverse_path: '',
    smart_match_info: null,
    smart_motion: null,
    source: 0,
    source_platform: 0,
    stable: {
      matrix_path: '',
      stable_level: 0,
      time_range: { duration: 0, start: 0 }
    },
    surface_trackings: [],
    team_id: '',
    type: isPhoto ? 'photo' : 'video',
    unique_id: '',
    video_algorithm: {
      aigc_generate: null,
      aigc_generate_list: [],
      ai_background_configs: [],
      ai_expression_driven: null,
      ai_in_painting_config: [],
      ai_motion_driven: null,
      algorithms: [],
      complement_frame_config: null,
      deflicker: null,
      gameplay_configs: [],
      image_interpretation: null,
      motion_blur_config: null,
      mouth_shape_driver: null,
      noise_reduction: null,
      path: '',
      quality_enhance: null,
      skip_algorithm_index: [],
      smart_complement_frame: null,
      story_video_modify_video_config: {
        generate_card_id: '',
        generate_id: '',
        is_overwrite_last_video: false,
        task_id: '',
        tracker_task_id: ''
      },
      super_resolution: null,
      time_range: null
    },
    video_mask_shadow: {
      alpha: 0,
      angle: 0,
      blur: 0,
      color: '',
      distance: 0,
      path: '',
      resource_id: ''
    },
    video_mask_stroke: {
      alpha: 0,
      color: '',
      distance: 0,
      horizontal_shift: 0,
      path: '',
      resource_id: '',
      size: 0,
      texture: 0,
      type: '',
      vertical_shift: 0
    },
    width: width || 1920,
    workflow_node_id: ''
  };
}

function createAudioMaterial({ id, fullPath, fileName, durationUs }) {
  return {
    aigc_audio_generate_info: null,
    aigc_audio_type: 'none',
    aigc_history_id: '',
    aigc_item_id: '',
    ai_music_enter_from: '',
    ai_music_generate_scene: 0,
    ai_music_type: 0,
    app_id: 0,
    category_id: '',
    category_name: 'local',
    check_flag: 1,
    cloned_model_type: '',
    copyright_limit_type: 'none',
    duration: durationUs,
    effect_id: '',
    formula_id: '',
    id,
    intensifies_path: '',
    is_ai_clone_tone: false,
    is_ai_clone_tone_post: false,
    is_ai_generate_content: false,
    is_text_edit_overdub: false,
    is_ugc: false,
    local_material_id: '',
    lyric_type: 0,
    mock_tone_speaker: '',
    moyin_emotion: '',
    music_id: '',
    music_source: '',
    name: fileName,
    path: toForwardSlashes(fullPath),
    pgc_id: '',
    pgc_name: '',
    query: '',
    request_id: '',
    resource_id: '',
    search_id: '',
    similiar_music_info: { original_song_id: '', original_song_name: '' },
    sound_separate_type: '',
    source_from: '',
    source_platform: 0,
    team_id: '',
    text_id: '',
    third_resource_id: '',
    tone_category_id: '',
    tone_category_name: '',
    tone_effect_id: '',
    tone_effect_name: '',
    tone_emotion_name_key: '',
    tone_emotion_role: '',
    tone_emotion_scale: 0,
    tone_emotion_selection: '',
    tone_emotion_style: '',
    tone_platform: '',
    tone_second_category_id: '',
    tone_second_category_name: '',
    tone_speaker: '',
    tts_benefit_info: {
      benefit_amount: -1,
      benefit_log_extra: '',
      benefit_log_id: '',
      benefit_type: 'none'
    },
    tts_generate_scene: '',
    tts_language_info: null,
    tts_task_id: '',
    type: 'extract_music',
    unique_id: '',
    video_id: '',
    wave_points: []
  };
}

function createTextMaterial({
  id,
  text,
  styledLines = null, // optional array of { text, fontSize, color, bold, outline, strokeWidth }
  fontSize = 6.5,
  color = '#FFFFFF',
  bold = false,
  outline = true,
  strokeWidth = 0.04,
  bgColor = '#000000',
  bgAlpha = 0,
  alignment = 1,
  type = 'text'
}) {
  let fullText = text;
  let styles = [];

  if (Array.isArray(styledLines) && styledLines.length > 0) {
    fullText = styledLines.map((l) => l.text).join('\n');
    let offset = 0;
    for (let i = 0; i < styledLines.length; i++) {
      const line = styledLines[i];
      const len = line.text.length;
      const rgb = hexToRgb01(line.color || color, [1, 1, 1]);
      const st = {
        fill: {
          alpha: 1,
          content: {
            render_type: 'solid',
            solid: { alpha: 1, color: rgb }
          }
        },
        range: [offset, offset + len],
        size: line.fontSize ?? fontSize,
        bold: Boolean(line.bold)
      };
      if (line.outline !== false && outline) {
        st.strokes = [
          {
            content: {
              solid: { alpha: 0.9, color: [0, 0, 0] }
            },
            width: line.strokeWidth ?? strokeWidth
          }
        ];
      }
      styles.push(st);
      offset += len + 1; // +1 for '\n'
    }
  } else {
    const rgb = hexToRgb01(color, [1, 1, 1]);
    const styleObj = {
      fill: {
        alpha: 1,
        content: {
          render_type: 'solid',
          solid: { alpha: 1, color: rgb }
        }
      },
      range: [0, fullText.length],
      size: fontSize,
      bold: Boolean(bold)
    };
    if (outline) {
      styleObj.strokes = [
        {
          content: {
            solid: { alpha: 0.9, color: [0, 0, 0] }
          },
          width: strokeWidth
        }
      ];
    }
    styles = [styleObj];
  }

  const contentJson = JSON.stringify({
    text: fullText,
    styles
  });

  const hasBg = bgAlpha > 0.01;
  return {
    add_type: type === 'subtitle' ? 2 : 0,
    alignment,
    background_alpha: hasBg ? Math.min(1, Math.max(0, bgAlpha)) : 0,
    background_color: hasBg ? bgColor : '',
    background_fill: hasBg ? bgColor : '',
    background_height: 0.14,
    background_horizontal_offset: 0,
    background_round_radius: 0.18,
    background_style: hasBg ? 1 : 0,
    background_vertical_offset: 0,
    background_width: 0.14,
    base_content: '',
    bold_width: bold ? 0.008 : 0,
    border_alpha: outline ? 0.9 : 0,
    border_color: outline ? '#000000' : '',
    border_width: outline ? strokeWidth : 0,
    caption_template_info: {
      category_id: '',
      category_name: '',
      effect_id: '',
      is_new: false,
      path: '',
      request_id: '',
      resource_id: '',
      resource_name: '',
      source_platform: 0,
      third_resource_id: ''
    },
    check_flag: hasBg ? 23 : 7,
    combo_info: { text_templates: [] },
    content: contentJson,
    current_words: { end_time: [], start_time: [], text: [] },
    cutoff_postfix: '',
    enable_path_typesetting: false,
    fixed_height: -1,
    fixed_width: -1,
    font_category_id: '',
    font_category_name: '',
    font_id: '',
    font_name: '',
    font_path: '',
    font_resource_id: '',
    font_size: fontSize,
    font_source_platform: 0,
    font_team_id: '',
    font_third_resource_id: '',
    font_title: 'none',
    font_url: '',
    fonts: [],
    force_apply_line_max_width: false,
    global_alpha: 1,
    group_id: '',
    has_shadow: true,
    id,
    initial_scale: 1,
    inner_padding: -1,
    is_batch_replace: false,
    is_lyric_effect: false,
    is_rich_text: false,
    is_words_linear: false,
    italic_degree: 0,
    ktv_color: '',
    language: '',
    layer_weight: 1,
    letter_spacing: 0,
    line_feed: 1,
    line_max_width: 0.86,
    line_spacing: 0.04,
    lyric_group_id: '',
    lyrics_template: {
      category_id: '',
      category_name: '',
      effect_id: '',
      panel: '',
      path: '',
      request_id: '',
      resource_id: '',
      resource_name: ''
    },
    multi_language_current: 'none',
    name: '',
    offset_on_path: 0,
    oneline_cutoff: false,
    operation_type: 0,
    original_size: [],
    preset_category: '',
    preset_category_id: '',
    preset_has_set_alignment: false,
    preset_id: '',
    preset_index: 0,
    preset_name: '',
    recognize_task_id: '',
    recognize_text: '',
    recognize_type: 0,
    relevance_segment: [],
    shadow_alpha: 0.75,
    shadow_angle: -45,
    shadow_color: '#000000',
    shadow_distance: 4,
    shadow_point: { x: 0.6363961030678928, y: -0.6363961030678928 },
    shadow_smoothing: 0.45,
    shape_clip_x: false,
    shape_clip_y: false,
    source_from: '',
    ssml_content: '',
    style_name: '',
    sub_template_id: -1,
    sub_type: 0,
    subtitle_keywords: null,
    subtitle_keywords_config: null,
    subtitle_template_original_fontsize: 0,
    text_alpha: 1,
    text_color: color,
    text_curve: null,
    text_exceeds_path_process_type: 0,
    text_loop_on_path: false,
    text_preset_resource_id: '',
    text_size: 30,
    text_to_audio_ids: [],
    text_typesetting_path_index: 0,
    text_typesetting_paths: null,
    text_typesetting_paths_file: '',
    translate_original_text: '',
    tts_auto_update: false,
    type,
    typesetting: 0,
    underline: false,
    underline_offset: 0.22,
    underline_width: 0.05,
    use_effect_default_color: true,
    words: { end_time: [], start_time: [], text: [] }
  };
}

function attachStandardExtraMaterials(materials, speedValue = 1) {
  const speedId = uuidUpper();
  const placeholderId = uuidUpper();
  const canvasId = uuidUpper();
  const animId = uuidUpper();
  const soundMapId = uuidUpper();
  const matColorId = uuidUpper();
  const vocalSepId = uuidUpper();

  materials.speeds.push({
    id: speedId,
    type: 'speed',
    mode: 0,
    speed: speedValue,
    curve_speed: null
  });
  materials.placeholder_infos.push({
    id: placeholderId,
    type: 'placeholder_info',
    meta_type: 'none',
    res_path: '',
    res_text: '',
    error_path: '',
    error_text: ''
  });
  materials.canvases.push({
    id: canvasId,
    type: 'canvas_color',
    color: '',
    blur: 0,
    image: '',
    album_image: '',
    image_id: '',
    image_name: '',
    source_platform: 0,
    team_id: ''
  });
  materials.material_animations.push({
    id: animId,
    type: 'sticker_animation',
    animations: [],
    multi_language_current: 'none'
  });
  materials.sound_channel_mappings.push({
    id: soundMapId,
    type: 'none',
    audio_channel_mapping: 0,
    is_config_open: false
  });
  materials.material_colors.push({
    id: matColorId,
    is_color_clip: false,
    is_gradient: false,
    solid_color: '',
    gradient_colors: [],
    gradient_percents: [],
    gradient_angle: 90,
    width: 0,
    height: 0
  });
  materials.vocal_separations.push({
    id: vocalSepId,
    type: 'vocal_separation',
    choice: 0,
    removed_sounds: [],
    time_range: null,
    production_path: '',
    final_algorithm: '',
    enter_from: ''
  });

  return [speedId, placeholderId, canvasId, animId, soundMapId, matColorId, vocalSepId];
}

function createBaseSegment({
  materialId,
  sourceStartUs,
  sourceDurationUs,
  targetStartUs,
  targetDurationUs,
  speed = 1,
  volume = 1,
  extraMaterialRefs = [],
  clip = null,
  renderIndex = 0,
  trackRenderIndex = 0,
  enableAdjust = false
}) {
  return {
    id: uuidUpper(),
    source_timerange:
      sourceDurationUs != null
        ? { start: sourceStartUs, duration: sourceDurationUs }
        : null,
    target_timerange: { start: targetStartUs, duration: targetDurationUs },
    render_timerange: { start: 0, duration: 0 },
    desc: '',
    state: 0,
    speed,
    is_loop: false,
    is_tone_modify: false,
    reverse: false,
    intensifies_audio: false,
    cartoon: false,
    volume,
    last_nonzero_volume: volume > 0 ? volume : 1,
    clip,
    uniform_scale: clip ? { on: true, value: 1 } : null,
    material_id: materialId,
    extra_material_refs: extraMaterialRefs,
    render_index: renderIndex,
    keyframe_refs: [],
    enable_lut: enableAdjust,
    enable_adjust: enableAdjust,
    enable_hsl: false,
    visible: true,
    group_id: '',
    enable_color_curves: true,
    enable_hsl_curves: true,
    track_render_index: trackRenderIndex,
    hdr_settings: enableAdjust ? { mode: 1, intensity: 1, nits: 1000 } : null,
    hdr_vivid_settings: null,
    enable_color_wheels: true,
    track_attribute: 0,
    is_placeholder: false,
    template_id: '',
    enable_smart_color_adjust: false,
    template_scene: 'default',
    common_keyframes: [],
    caption_info: null,
    responsive_layout: {
      enable: false,
      target_follow: '',
      size_layout: 0,
      horizontal_pos_layout: 0,
      vertical_pos_layout: 0
    },
    enable_color_match_adjust: false,
    enable_color_correct_adjust: false,
    enable_adjust_mask: false,
    raw_segment_id: '',
    lyric_keyframes: null,
    enable_video_mask: true,
    digital_human_template_group_id: '',
    color_correct_alg_result: '',
    source: 'segmentsourcenormal',
    enable_mask_stroke: false,
    enable_mask_shadow: false,
    enable_color_adjust_pro: false,
    segment_color_tag: '',
    lumi_occlusion: null
  };
}

function registerInRootMetaInfo(draftsRoot, entry) {
  const rootMetaPath = path.join(draftsRoot, 'root_meta_info.json');
  if (!fs.existsSync(rootMetaPath)) return false;

  const raw = fs.readFileSync(rootMetaPath, 'utf8');
  const backupPath = path.join(draftsRoot, 'root_meta_info.json.studio-bak');
  if (!fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, raw, 'utf8');
  }

  const rootMeta = JSON.parse(raw);
  if (!Array.isArray(rootMeta.all_draft_store)) {
    rootMeta.all_draft_store = [];
  }

  // Remove any previous entry with the same draft_fold_path or draft_name
  const normFold = entry.draft_fold_path.toLowerCase();
  rootMeta.all_draft_store = rootMeta.all_draft_store.filter(
    (d) => (d.draft_fold_path || '').toLowerCase() !== normFold
  );
  rootMeta.all_draft_store.unshift(entry);
  rootMeta.draft_ids = (rootMeta.draft_ids || 0) + 1;

  fs.writeFileSync(rootMetaPath, JSON.stringify(rootMeta), 'utf8');
  return true;
}

/**
 * Export a Studio timeline as a native CapCut Desktop draft project folder.
 */
export function exportCapCutDraft({
  project,
  timeline,
  draftName,
  resolution,
  target = 'capcut', // 'capcut' | 'exports'
  includeCaptions = true,
  includeOverlays = true,
  includeAudio = true,
  resolveMedia
}) {
  const safeName = sanitizeDraftName(draftName || project?.name || 'Shiomachi_Project');
  const capcutRoot = getDefaultCapCutDraftsRoot();
  const useCapCutRoot = target === 'capcut' && capcutRoot && fs.existsSync(capcutRoot);

  const parentDir = useCapCutRoot ? capcutRoot : path.join(EXPORTS_DIR, 'capcut');
  fs.mkdirSync(parentDir, { recursive: true });

  // Avoid overwriting an unrelated existing folder unless it was exported with same name:
  // If folder exists, append a short timestamp suffix so we never clobber user's CapCut edits.
  let finalFolderName = safeName;
  let draftDir = path.join(parentDir, finalFolderName);
  if (fs.existsSync(draftDir)) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(4, 13);
    finalFolderName = `${safeName}_${stamp}`;
    draftDir = path.join(parentDir, finalFolderName);
  }
  fs.mkdirSync(draftDir, { recursive: true });

  const { width: canvasWidth, height: canvasHeight } = parseResolution(
    resolution,
    timeline.aspectRatio
  );
  const fps = Number(timeline.fps) || 30;
  const nowSec = Math.floor(Date.now() / 1000);
  const nowUs = Date.now() * 1000;
  const draftId = uuidUpper();
  const contentId = uuidUpper();

  const materials = createEmptyMaterials();
  const tracks = [];
  const draftMetaMaterials = [];
  const seenMetaPaths = new Set();
  const warnings = [];
  let totalMaterialBytes = 0;

  const registerMetaMaterial = (mediaRec, metetype, durationUs) => {
    const normPath = toForwardSlashes(mediaRec.fullPath);
    if (seenMetaPaths.has(normPath)) return;
    seenMetaPaths.add(normPath);
    try {
      totalMaterialBytes += fs.statSync(mediaRec.fullPath).size;
    } catch {
      // ignore
    }
    draftMetaMaterials.push({
      ai_group_type: '',
      create_time: nowSec,
      duration: durationUs,
      enter_from: 0,
      extra_info: mediaRec.name || path.basename(mediaRec.fullPath),
      file_Path: normPath,
      height: mediaRec.height || 0,
      id: uuidUpper().toLowerCase(),
      import_time: nowSec,
      import_time_ms: nowUs,
      item_source: 1,
      material_color_tag: '',
      md5: '',
      metetype,
      roughcut_time_range: { duration: durationUs, start: 0 },
      sub_time_range: { duration: -1, start: -1 },
      type: 0,
      width: mediaRec.width || 0
    });
  };

  let maxTimelineUs = 0;
  let firstThumbnailId = null;

  // 1. Main Video Track (V1)
  const placedVideos = computeContiguousVideoClips(timeline);
  const mainVideoSegments = [];
  let trackRenderIdx = 0;

  for (const pv of placedVideos) {
    const rec = resolveMedia(pv.clip.mediaId);
    if (!rec || !rec.fullPath || !fs.existsSync(rec.fullPath)) {
      warnings.push(`Missing video media for clip "${pv.clip.name}" (${pv.clip.mediaId})`);
      continue;
    }
    if (!firstThumbnailId) firstThumbnailId = pv.clip.mediaId;

    const matId = uuidUpper();
    const fileDurUs = toUs(rec.duration || pv.clip.sourceDuration || pv.sourceDuration);
    materials.videos.push(
      createVideoMaterial({
        id: matId,
        fullPath: rec.fullPath,
        fileName: rec.name || path.basename(rec.fullPath),
        durationUs: fileDurUs,
        width: rec.width || canvasWidth,
        height: rec.height || canvasHeight,
        hasAudio: pv.clip.hasAudio !== false && rec.hasAudio !== false,
        isPhoto: rec.kind === 'image'
      })
    );
    registerMetaMaterial(rec, rec.kind === 'image' ? 'photo' : 'video', fileDurUs);

    const extraRefs = attachStandardExtraMaterials(materials, pv.speed);
    const crop = pv.clip.crop || { zoom: 1, x: 0, y: 0 };
    const zoom = Math.max(0.5, Math.min(3, crop.zoom || 1));
    const tx = (crop.x || 0) / 50;
    const ty = -(crop.y || 0) / 50;

    const targetStartUs = toUs(pv.targetStart);
    const targetDurationUs = toUs(pv.targetDuration);
    const sourceStartUs = toUs(pv.sourceStart);
    const sourceDurationUs = Math.min(
      Math.max(100_000, toUs(pv.sourceDuration)),
      Math.max(100_000, fileDurUs - sourceStartUs)
    );

    mainVideoSegments.push(
      createBaseSegment({
        materialId: matId,
        sourceStartUs,
        sourceDurationUs,
        targetStartUs,
        targetDurationUs,
        speed: pv.speed,
        volume: pv.clip.muted ? 0 : Math.max(0, Math.min(2, pv.clip.volume ?? 1)),
        extraMaterialRefs: extraRefs,
        clip: {
          alpha: 1,
          flip: { horizontal: false, vertical: false },
          rotation: 0,
          rotation3d: [],
          scale: { x: zoom, y: zoom },
          transform: { x: tx, y: ty }
        },
        renderIndex: 0,
        trackRenderIndex: trackRenderIdx,
        enableAdjust: true
      })
    );

    maxTimelineUs = Math.max(maxTimelineUs, targetStartUs + targetDurationUs);
  }

  tracks.push({
    attribute: 0,
    flag: 0,
    id: uuidUpper(),
    is_default_name: true,
    name: '',
    segments: mainVideoSegments,
    type: 'video'
  });
  trackRenderIdx++;

  // 2. Image Overlays (secondary video track, flag: 2)
  const imageOverlayItems = [];
  if (includeOverlays) {
    for (const ov of timeline.overlays || []) {
      if (ov.kind !== 'image' || !ov.mediaId) continue;
      const rec = resolveMedia(ov.mediaId);
      if (!rec || !rec.fullPath || !fs.existsSync(rec.fullPath)) {
        warnings.push(`Missing image media for overlay "${ov.label || ov.id}"`);
        continue;
      }
      const startUs = toUs(ov.start);
      const endUs = Math.max(startUs + 100_000, toUs(ov.end));
      imageOverlayItems.push({ ov, rec, startUs, endUs });
    }
  }

  for (const lane of packIntoLanes(imageOverlayItems)) {
    const segs = [];
    for (const { ov, rec, startUs, endUs } of lane) {
      const durUs = endUs - startUs;
      const matId = uuidUpper();
      materials.videos.push(
        createVideoMaterial({
          id: matId,
          fullPath: rec.fullPath,
          fileName: rec.name || path.basename(rec.fullPath),
          durationUs: 10_800_000_000, // CapCut standard photo duration (3 hours)
          width: rec.width || canvasWidth,
          height: rec.height || canvasHeight,
          hasAudio: false,
          isPhoto: true
        })
      );
      registerMetaMaterial(rec, 'photo', 10_800_000_000);
      const extraRefs = attachStandardExtraMaterials(materials, 1);
      const sc = Math.max(0.05, Math.min(3, (ov.scale || 25) / 100));
      const tx = ((ov.x ?? 50) - 50) / 50;
      const ty = (50 - (ov.y ?? 50)) / 50;

      segs.push(
        createBaseSegment({
          materialId: matId,
          sourceStartUs: 0,
          sourceDurationUs: durUs,
          targetStartUs: startUs,
          targetDurationUs: durUs,
          speed: 1,
          volume: 0,
          extraMaterialRefs: extraRefs,
          clip: {
            alpha: Math.max(0, Math.min(1, ov.opacity ?? 1)),
            flip: { horizontal: false, vertical: false },
            rotation: 0,
            rotation3d: [],
            scale: { x: sc, y: sc },
            transform: { x: tx, y: ty }
          },
          renderIndex: 1000 + trackRenderIdx,
          trackRenderIndex: trackRenderIdx,
          enableAdjust: true
        })
      );
      maxTimelineUs = Math.max(maxTimelineUs, endUs);
    }
    tracks.push({
      attribute: 0,
      flag: 2,
      id: uuidUpper(),
      is_default_name: true,
      name: '',
      segments: segs,
      type: 'video'
    });
    trackRenderIdx++;
  }

  // 3. Audio Tracks (BGM / SFX)
  let exportedAudioCount = 0;
  if (includeAudio && (timeline.audioClips || []).length > 0) {
    const audioItems = [];
    for (const ac of timeline.audioClips) {
      const rec = resolveMedia(ac.mediaId);
      if (!rec || !rec.fullPath || !fs.existsSync(rec.fullPath)) {
        warnings.push(`Missing audio media for "${ac.name}" (${ac.mediaId})`);
        continue;
      }
      const trimStart = Math.max(0, ac.trimStart || 0);
      const rawDur = Math.max(0.1, (ac.trimEnd || ac.sourceDuration || rec.duration || 5) - trimStart);
      const startUs = toUs(ac.start || 0);
      const durUs = toUs(rawDur);
      audioItems.push({ ac, rec, trimStartUs: toUs(trimStart), startUs, endUs: startUs + durUs, durUs });
    }

    for (const lane of packIntoLanes(audioItems)) {
      const segs = [];
      for (const { ac, rec, trimStartUs, startUs, endUs, durUs } of lane) {
        const matId = uuidUpper();
        const fileDurUs = toUs(rec.duration || ac.sourceDuration || rawDurationFallback(durUs));
        materials.audios.push(
          createAudioMaterial({
            id: matId,
            fullPath: rec.fullPath,
            fileName: rec.name || path.basename(rec.fullPath),
            durationUs: fileDurUs
          })
        );
        registerMetaMaterial(rec, 'music', fileDurUs);

        const speedId = uuidUpper();
        const animId = uuidUpper();
        const soundMapId = uuidUpper();
        const vocalSepId = uuidUpper();
        materials.speeds.push({ id: speedId, type: 'speed', mode: 0, speed: 1, curve_speed: null });
        materials.material_animations.push({
          id: animId,
          type: 'sticker_animation',
          animations: [],
          multi_language_current: 'none'
        });
        materials.sound_channel_mappings.push({
          id: soundMapId,
          type: 'none',
          audio_channel_mapping: 0,
          is_config_open: false
        });
        materials.vocal_separations.push({
          id: vocalSepId,
          type: 'vocal_separation',
          choice: 0,
          removed_sounds: [],
          time_range: null,
          production_path: '',
          final_algorithm: '',
          enter_from: ''
        });

        segs.push(
          createBaseSegment({
            materialId: matId,
            sourceStartUs: trimStartUs,
            sourceDurationUs: durUs,
            targetStartUs: startUs,
            targetDurationUs: durUs,
            speed: 1,
            volume: ac.muted ? 0 : Math.max(0, Math.min(2, ac.volume ?? 0.5)),
            extraMaterialRefs: [speedId, animId, soundMapId, vocalSepId],
            clip: null,
            renderIndex: 0,
            trackRenderIndex: trackRenderIdx,
            enableAdjust: false
          })
        );
        exportedAudioCount++;
        maxTimelineUs = Math.max(maxTimelineUs, endUs);
      }

      tracks.push({
        attribute: 0,
        flag: 0,
        id: uuidUpper(),
        is_default_name: true,
        name: '',
        segments: segs,
        type: 'audio'
      });
      trackRenderIdx++;
    }
  }

  // 4. Text Overlays (Titles / Chapters / Lower Thirds)
  let exportedOverlayCount = 0;
  if (includeOverlays && (timeline.overlays || []).length > 0) {
    const textOverlayItems = [];
    for (const ov of timeline.overlays) {
      if (ov.kind === 'image') continue;
      const mainSize = Number(
        Math.max(5.2, Math.min(8.2, (ov.fontSize || 34) * 0.21)).toFixed(1)
      );
      const eyebrowSize = Number(Math.max(3.6, mainSize * 0.56).toFixed(1));
      const subSize = Number(Math.max(4.0, mainSize * 0.68).toFixed(1));

      const styledLines = [];
      if ((ov.eyebrow || '').trim()) {
        styledLines.push({
          text: ov.eyebrow.trim(),
          fontSize: eyebrowSize,
          color: ov.accentColor || '#FDE68A',
          bold: false,
          outline: true,
          strokeWidth: 0.03
        });
      }
      if ((ov.text || '').trim()) {
        styledLines.push({
          text: ov.text.trim(),
          fontSize: mainSize,
          color: ov.color || '#FFFDF7',
          bold: ov.kind === 'title_card',
          outline: true,
          strokeWidth: 0.04
        });
      }
      if ((ov.subtext || '').trim()) {
        styledLines.push({
          text: ov.subtext.trim(),
          fontSize: subSize,
          color: ov.color || '#FFFDF7',
          bold: false,
          outline: true,
          strokeWidth: 0.035
        });
      }
      if (styledLines.length === 0) continue;

      const startUs = toUs(ov.start);
      const endUs = Math.max(startUs + 200_000, toUs(ov.end));
      textOverlayItems.push({ ov, styledLines, mainSize, startUs, endUs });
    }

    // Estimate visual width in CapCut normalized units (-1..+1 = full canvas width = 2.0)
    const estimateLineNormWidth = (str, size) => {
      let units = 0;
      for (const ch of str) {
        units += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1.55 : 0.9;
      }
      // On 16:9 canvas, 1 ASCII char at CapCut size 1 is ~0.0058 of full width (0.0116 in -1..1)
      const aspectScale = canvasHeight > canvasWidth ? 1.75 : 1.0;
      return Math.min(1.6, units * size * 0.0062 * aspectScale);
    };

    for (const lane of packIntoLanes(textOverlayItems)) {
      const segs = [];
      for (const { ov, styledLines, mainSize, startUs, endUs } of lane) {
        const matId = uuidUpper();
        const animId = uuidUpper();
        const align = ov.align || 'center';
        const alignMap = { left: 0, center: 1, right: 2 };

        materials.texts.push(
          createTextMaterial({
            id: matId,
            text: styledLines.map((l) => l.text).join('\n'),
            styledLines,
            fontSize: mainSize,
            color: ov.color || '#FFFDF7',
            bold: ov.kind === 'title_card',
            outline: true,
            strokeWidth: 0.04,
            bgColor: ov.bgColor || '#000000',
            bgAlpha: ov.bgOpacity || 0,
            alignment: alignMap[align] ?? 1,
            type: 'text'
          })
        );
        materials.material_animations.push({
          id: animId,
          type: 'sticker_animation',
          animations: [],
          multi_language_current: 'none'
        });

        // CapCut transform.x / transform.y anchor at the CENTER of the text box (-1..+1).
        // Offset by half estimated box size when left/right aligned so text stays inside safe margins.
        const maxLineW = Math.max(...styledLines.map((l) => estimateLineNormWidth(l.text, l.fontSize)));
        const estBlockH = styledLines.reduce((acc, l) => acc + l.fontSize * 0.022, 0);
        const rawX = ((ov.x ?? 50) - 50) / 50;
        const rawY = (50 - (ov.y ?? 50)) / 50;

        let tx = rawX;
        if (align === 'left') {
          tx = rawX + maxLineW / 2;
        } else if (align === 'right') {
          tx = rawX - maxLineW / 2;
        }
        const minTx = -0.9 + maxLineW / 2;
        const maxTx = 0.9 - maxLineW / 2;
        tx = minTx < maxTx ? Math.max(minTx, Math.min(maxTx, tx)) : 0;

        let ty = rawY - estBlockH / 2;
        ty = Math.max(-0.82, Math.min(0.76 - estBlockH / 2, ty));

        segs.push(
          createBaseSegment({
            materialId: matId,
            sourceStartUs: null,
            sourceDurationUs: null,
            targetStartUs: startUs,
            targetDurationUs: endUs - startUs,
            speed: 1,
            volume: 1,
            extraMaterialRefs: [animId],
            clip: {
              alpha: Math.max(0, Math.min(1, ov.opacity ?? 1)),
              flip: { horizontal: false, vertical: false },
              rotation: 0,
              scale: { x: 1, y: 1 },
              transform: { x: Number(tx.toFixed(4)), y: Number(ty.toFixed(4)) }
            },
            renderIndex: 14000 + trackRenderIdx,
            trackRenderIndex: trackRenderIdx,
            enableAdjust: false
          })
        );
        exportedOverlayCount++;
        maxTimelineUs = Math.max(maxTimelineUs, endUs);
      }

      tracks.push({
        attribute: 0,
        flag: 0,
        id: uuidUpper(),
        is_default_name: true,
        name: '',
        segments: segs,
        type: 'text'
      });
      trackRenderIdx++;
    }
  }

  // 5. Captions (Separate JP Primary & EN Secondary tracks)
  let exportedCaptionCount = 0;
  const captions = timeline.captions || [];
  const capStyle = timeline.captionStyle || {
    position: 'bottom',
    gap: 6,
    primary: { visible: true, fontSize: 30, color: '#FFFFFF', boxStyle: 'shadow', bgColor: '#000000', bgOpacity: 0.55, outline: true, bold: false },
    secondary: { visible: true, fontSize: 20, color: '#FDE68A', boxStyle: 'shadow', bgColor: '#000000', bgOpacity: 0.55, outline: true, bold: false }
  };

  if (includeCaptions && captions.length > 0) {
    const posY =
      capStyle.position === 'top'
        ? { jp: 0.82, en: 0.72 }
        : capStyle.position === 'center'
        ? { jp: 0.05, en: -0.05 }
        : { jp: -0.75, en: -0.86 };

    const addCaptionTracks = (items, langStyle, yPos, isPrimary) => {
      if (!items.length) return;
      // CapCut's Font Size slider snaps to integers (5 is the cleanest base).
      // Use clip.scale for smooth, refined cinema subtitle sizing:
      //   Studio 30px JP -> font_size 5 @ scale ~0.82
      //   Studio 20px EN -> font_size 5 @ scale ~0.66
      const baseFontSize = 5;
      const studioPx = langStyle.fontSize || (isPrimary ? 30 : 20);
      const scaleVal = Number(
        Math.max(0.45, Math.min(1.4, (studioPx / (isPrimary ? 36.5 : 30.5)))).toFixed(2)
      );
      const bgAlpha =
        langStyle.boxStyle === 'pill' || langStyle.boxStyle === 'bar'
          ? langStyle.bgOpacity ?? 0.65
          : 0;

      // Primary (JP) uses 'subtitle' so "Apply to all main captions" affects JP ONLY.
      // Secondary (EN) uses 'lyrics' — a completely separate CapCut caption pool with its own
      // independent "Apply to all" checkbox that never crosses over with JP!
      const capCutTextType = isPrimary ? 'subtitle' : 'lyrics';

      for (const lane of packIntoLanes(items)) {
        const segs = [];
        for (const item of lane) {
          const matId = uuidUpper();
          const animId = uuidUpper();
          materials.texts.push(
            createTextMaterial({
              id: matId,
              text: item.text,
              fontSize: baseFontSize,
              color: langStyle.color || '#FFFFFF',
              bold: Boolean(langStyle.bold),
              outline: langStyle.outline !== false,
              strokeWidth: isPrimary ? 0.04 : 0.035,
              bgColor: langStyle.bgColor || '#000000',
              bgAlpha,
              alignment: 1,
              type: capCutTextType
            })
          );
          materials.material_animations.push({
            id: animId,
            type: 'sticker_animation',
            animations: [],
            multi_language_current: 'none'
          });

          segs.push(
            createBaseSegment({
              materialId: matId,
              sourceStartUs: null,
              sourceDurationUs: null,
              targetStartUs: item.startUs,
              targetDurationUs: item.endUs - item.startUs,
              speed: 1,
              volume: 1,
              extraMaterialRefs: [animId],
              clip: {
                alpha: 1,
                flip: { horizontal: false, vertical: false },
                rotation: 0,
                scale: { x: scaleVal, y: scaleVal },
                transform: { x: 0, y: yPos }
              },
              renderIndex: 15000 + trackRenderIdx,
              trackRenderIndex: trackRenderIdx,
              enableAdjust: false
            })
          );
          exportedCaptionCount++;
          maxTimelineUs = Math.max(maxTimelineUs, item.endUs);
        }

        tracks.push({
          attribute: 0,
          flag: 0,
          id: uuidUpper(),
          is_default_name: true,
          name: '',
          segments: segs,
          type: 'text'
        });
        trackRenderIdx++;
      }
    };

    const jpItems = [];
    const enItems = [];
    for (const c of captions) {
      const startUs = toUs(c.start);
      const endUs = Math.max(startUs + 150_000, toUs(c.end));
      const jp = (c.jpText || '').trim();
      const en = (c.enText || '').trim();
      if (jp || en) {
        if (jp && capStyle.primary?.visible !== false) jpItems.push({ text: jp, startUs, endUs });
        if (en && capStyle.secondary?.visible !== false) enItems.push({ text: en, startUs, endUs });
      } else if ((c.text || '').trim() && capStyle.primary?.visible !== false) {
        jpItems.push({ text: c.text.trim(), startUs, endUs });
      }
    }

    const bothPresent = jpItems.length > 0 && enItems.length > 0;
    addCaptionTracks(jpItems, capStyle.primary || {}, bothPresent ? posY.jp : posY.en, true);
    addCaptionTracks(enItems, capStyle.secondary || {}, posY.en, false);
  }

  // Assemble draft_content.json (matching CapCut Desktop 191.0.0 schema)
  const platformInfo = {
    app_id: 359289,
    app_source: 'cc',
    app_version: '5.5.0',
    device_id: '',
    hard_disk_id: '',
    mac_address: '',
    os: process.platform === 'darwin' ? 'mac' : 'windows',
    os_version: '10.0.22631'
  };

  const draftContent = {
    canvas_config: {
      background: null,
      height: canvasHeight,
      ratio: aspectRatioLabel(timeline.aspectRatio),
      width: canvasWidth
    },
    color_space: 0,
    config: {
      adjust_max_index: 1,
      attachment_info: [],
      combination_max_index: 1,
      export_range: null,
      extract_audio_last_index: 1,
      lyrics_recognition_id: '',
      lyrics_sync: true,
      lyrics_taskinfo: [],
      maintrack_adsorb: true,
      material_save_mode: 0,
      multi_language_current: 'none',
      multi_language_list: [],
      multi_language_main: 'none',
      multi_language_mode: 'none',
      original_sound_last_index: 1,
      record_audio_last_index: 1,
      sticker_max_index: 1,
      subtitle_keywords_config: null,
      subtitle_recognition_id: '',
      subtitle_sync: true,
      subtitle_taskinfo: [],
      system_font_list: [],
      video_mute: false,
      zoom_info_params: null
    },
    cover: null,
    create_time: nowSec,
    draft_type: 'video',
    duration: maxTimelineUs,
    extra_info: null,
    fps,
    free_render_index_mode_on: false,
    function_assistant_info: {
      audio_noise_segid_list: [],
      auto_adjust: false,
      auto_adjust_fixed: false,
      auto_adjust_segid_list: [],
      auto_caption: false,
      auto_caption_segid_list: [],
      auto_caption_template_id: '',
      caption_opt: false,
      caption_opt_segid_list: [],
      color_correction: false,
      color_correction_fixed: false,
      color_correction_segid_list: [],
      deflicker_segid_list: [],
      enhance_quality: false,
      enhance_quality_fixed: false,
      enhance_quality_segid_list: [],
      enhance_voice_segid_list: [],
      enlarge_segid_list: [],
      eye_correction: false,
      eye_correction_segid_list: [],
      fixed_rec_applied: false,
      fps: { den: 1, num: 0 },
      normalize_loudness: false,
      normalize_loudness_audio_denoise_segid_list: [],
      normalize_loudness_fixed: false,
      normalize_loudness_segid_list: [],
      retouch: false,
      retouch_fixed: false,
      retouch_segid_list: [],
      smart_rec_applied: false,
      smart_segid_list: [],
      smooth_slow_motion_fixed: false,
      video_noise_segid_list: []
    },
    group_container: null,
    id: contentId,
    is_drop_frame_timecode: false,
    keyframe_graph_list: [],
    keyframes: {
      adjusts: [],
      audios: [],
      effects: [],
      filters: [],
      handwrites: [],
      stickers: [],
      texts: [],
      videos: []
    },
    last_modified_platform: platformInfo,
    lyrics_effects: [],
    materials,
    mixed_track_mode_on: false,
    mutable_config: null,
    name: finalFolderName,
    new_version: '191.0.0',
    path: '',
    platform: platformInfo,
    relationships: [],
    render_index_track_mode_on: true,
    retouch_cover: null,
    smart_ads_info: { draft_url: '', page_from: '', routine: '' },
    source: 'default',
    static_cover_image_path: '',
    time_marks: null,
    tracks,
    uneven_animation_template_info: {
      composition: '',
      content: '',
      order: '',
      sub_template_info_list: []
    },
    update_time: nowSec,
    version: 360000
  };

  // Optional draft cover thumbnail
  let hasCover = false;
  if (firstThumbnailId) {
    const thumbPath = path.join(THUMBNAILS_DIR, `${firstThumbnailId}.jpg`);
    if (fs.existsSync(thumbPath)) {
      fs.copyFileSync(thumbPath, path.join(draftDir, 'draft_cover.jpg'));
      hasCover = true;
    }
  }

  const draftFoldPathFwd = toForwardSlashes(draftDir);
  const draftRootPathFwd = toForwardSlashes(parentDir);

  const draftMetaInfo = {
    cloud_draft_cover: false,
    cloud_draft_sync: false,
    cloud_package_completed_time: '',
    draft_cloud_capcut_purchase_info: '',
    draft_cloud_last_action_download: false,
    draft_cloud_package_type: '',
    draft_cloud_purchase_info: '',
    draft_cloud_template_id: '',
    draft_cloud_tutorial_info: '',
    draft_cloud_videocut_purchase_info: '',
    draft_cover: hasCover ? 'draft_cover.jpg' : '',
    draft_deeplink_url: '',
    draft_enterprise_info: {
      draft_enterprise_extra: '',
      draft_enterprise_id: '',
      draft_enterprise_name: '',
      enterprise_material: []
    },
    draft_fold_path: draftFoldPathFwd,
    draft_has_unfinished_aigc_video_effect: false,
    draft_id: draftId,
    draft_is_ae_produce: false,
    draft_is_ai_packaging_used: false,
    draft_is_ai_shorts: false,
    draft_is_ai_translate: false,
    draft_is_article_video_draft: false,
    draft_is_cloud_temp_draft: false,
    draft_is_from_deeplink: 'false',
    draft_is_infinite_canvas_draft: false,
    draft_is_invisible: false,
    draft_is_pippit_draft: false,
    draft_is_web_article_video: false,
    draft_materials: [
      { type: 0, value: draftMetaMaterials },
      { type: 1, value: [] },
      { type: 2, value: [] },
      { type: 3, value: [] },
      { type: 6, value: [] },
      { type: 7, value: [] },
      { type: 8, value: [] }
    ],
    draft_materials_copied_info: [],
    draft_name: finalFolderName,
    draft_need_rename_folder: false,
    draft_new_version: '',
    draft_removable_storage_device: '',
    draft_root_path: draftRootPathFwd,
    draft_segment_extra_info: [],
    draft_timeline_materials_size_: totalMaterialBytes,
    draft_type: '',
    draft_web_article_video_enter_from: '',
    pippit_avatar_url: '',
    pippit_extra_info: '',
    pippit_id: '',
    pippit_user_name: '',
    tm_draft_cloud_completed: '',
    tm_draft_cloud_entry_id: -1,
    tm_draft_cloud_modified: 0,
    tm_draft_cloud_parent_entry_id: -1,
    tm_draft_cloud_space_id: -1,
    tm_draft_cloud_user_id: -1,
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_draft_removed: 0,
    tm_duration: maxTimelineUs
  };

  // Write core CapCut draft files
  const contentJsonStr = JSON.stringify(draftContent);
  fs.writeFileSync(path.join(draftDir, 'draft_content.json'), contentJsonStr, 'utf8');
  fs.writeFileSync(path.join(draftDir, 'draft_content.json.bak'), contentJsonStr, 'utf8');
  fs.writeFileSync(path.join(draftDir, 'draft_meta_info.json'), JSON.stringify(draftMetaInfo), 'utf8');
  fs.writeFileSync(
    path.join(draftDir, 'draft_settings'),
    `[General]\ndraft_create_time=${nowSec}\ndraft_last_edit_time=${nowSec}\nreal_edit_seconds=0\nreal_edit_keys=0\ncloud_last_modify_platform=${process.platform === 'darwin' ? 'mac' : 'windows'}\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(draftDir, 'draft_agency_config.json'),
    JSON.stringify({
      is_auto_agency_enabled: false,
      is_auto_agency_popup: false,
      is_single_agency_mode: false,
      marterials: [],
      use_converter: false,
      video_resolution: canvasHeight
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(draftDir, 'draft_virtual_store.json'),
    JSON.stringify({ draft_materials: [], draft_virtual_store: [] }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(draftDir, 'timeline_layout.json'),
    JSON.stringify({
      dockItems: [{ dockIndex: 0, ratio: 1, timelineIds: [contentId], timelineNames: ['Timeline 01'] }],
      layoutOrientation: 1
    }),
    'utf8'
  );

  // Bonus: Write .srt files inside subtitles/ subfolder for optional CapCut SRT import
  const srtFiles = [];
  if (captions.length > 0) {
    const subDir = path.join(draftDir, 'subtitles');
    fs.mkdirSync(subDir, { recursive: true });
    const combinedSrt = buildSrtSubtitles(captions, capStyle);
    if (combinedSrt.trim()) {
      const p = path.join(subDir, `${finalFolderName}_combined.srt`);
      fs.writeFileSync(p, combinedSrt, 'utf8');
      srtFiles.push(p);
    }
    const jpOnly = captions.filter((c) => (c.jpText || '').trim());
    if (jpOnly.length > 0) {
      const jpSrt = buildSrtSubtitles(jpOnly, { ...capStyle, primary: { ...capStyle.primary, visible: true }, secondary: { ...capStyle.secondary, visible: false } });
      const p = path.join(subDir, `${finalFolderName}_jp.srt`);
      fs.writeFileSync(p, jpSrt, 'utf8');
      srtFiles.push(p);
    }
    const enOnly = captions.filter((c) => (c.enText || '').trim());
    if (enOnly.length > 0) {
      const enSrt = buildSrtSubtitles(enOnly, { ...capStyle, primary: { ...capStyle.primary, visible: false }, secondary: { ...capStyle.secondary, visible: true } });
      const p = path.join(subDir, `${finalFolderName}_en.srt`);
      fs.writeFileSync(p, enSrt, 'utf8');
      srtFiles.push(p);
    }
  }

  // Register in CapCut's root_meta_info.json so it shows immediately in CapCut Home
  let registeredInCapCut = false;
  if (useCapCutRoot) {
    try {
      registeredInCapCut = registerInRootMetaInfo(capcutRoot, {
        cloud_draft_cover: false,
        cloud_draft_sync: false,
        draft_cloud_last_action_download: false,
        draft_cloud_purchase_info: '',
        draft_cloud_template_id: '',
        draft_cloud_tutorial_info: '',
        draft_cloud_videocut_purchase_info: '',
        draft_cover: hasCover ? `${draftFoldPathFwd}\\draft_cover.jpg` : '',
        draft_fold_path: draftFoldPathFwd,
        draft_id: draftId,
        draft_is_ai_shorts: false,
        draft_is_cloud_temp_draft: false,
        draft_is_infinite_canvas_draft: false,
        draft_is_invisible: false,
        draft_is_pippit_draft: false,
        draft_is_web_article_video: false,
        draft_json_file: `${draftFoldPathFwd}\\draft_content.json`,
        draft_name: finalFolderName,
        draft_new_version: '',
        draft_root_path: draftRootPathFwd,
        draft_timeline_materials_size: totalMaterialBytes,
        draft_type: '',
        draft_web_article_video_enter_from: '',
        pippit_avatar_url: '',
        pippit_extra_info: '',
        pippit_id: '',
        pippit_user_name: '',
        streaming_edit_draft_ready: true,
        tm_draft_cloud_completed: '',
        tm_draft_cloud_entry_id: -1,
        tm_draft_cloud_modified: 0,
        tm_draft_cloud_parent_entry_id: -1,
        tm_draft_cloud_space_id: -1,
        tm_draft_cloud_user_id: -1,
        tm_draft_create: nowUs,
        tm_draft_modified: nowUs,
        tm_draft_removed: 0,
        tm_duration: maxTimelineUs
      });
    } catch (err) {
      warnings.push(`Draft created, but could not update CapCut root_meta_info.json: ${err.message}`);
    }
  }

  return {
    ok: true,
    draftName: finalFolderName,
    draftDir,
    target: useCapCutRoot ? 'capcut' : 'exports',
    registeredInCapCut,
    duration: Math.round((maxTimelineUs / US_PER_SEC) * 100) / 100,
    resolution: `${canvasWidth}x${canvasHeight}`,
    stats: {
      videoClips: mainVideoSegments.length,
      audioClips: exportedAudioCount,
      overlays: exportedOverlayCount + imageOverlayItems.length,
      captions: exportedCaptionCount,
      tracks: tracks.length,
      srtFiles: srtFiles.length
    },
    srtFiles,
    warnings
  };
}

function rawDurationFallback(durUs) {
  return Math.max(1, durUs / US_PER_SEC);
}
