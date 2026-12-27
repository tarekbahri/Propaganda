import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Box,
  Camera,
  Check,
  CheckSquare,
  Clock,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  Layers,
  Lightbulb,
  Lock,
  Magnet,
  Monitor,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  Redo2,
  Repeat,
  RotateCcw,
  Scissors,
  Search,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  Users,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { AppLanguage } from '../i18n/translations';
import {
  ALL_LASER_PATTERNS,
  getLaserPatternCode,
  getLaserPatternLabel,
} from '../stage/laserPatterns';
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  buildCueFromPaletteItem,
  durationUnitToSec,
  formatDurationByUnit,
  getCueEnvelopeSvgPaths,
  inferCueEnvelope,
  secToDurationUnit,
  snapDroppedTimeSec,
  type CuePaletteItem,
  type DurationInputUnit,
} from '../stage/timecodePalette';
import { TimecodeCuePalette } from './TimecodeCuePalette';
import { TimecodeLongPressMenu } from './TimecodeLongPressMenu';
import { buildCueSheetCsv } from '../utils/mvrInterop';
import {
  DEFAULT_PHASER_CONFIG,
  PHASER_SHAPE_META,
  bakePhaserToTimelineCues,
  type PhaserConfig,
} from '../stage/phaserEngine';
import {
  GOBO_PATTERNS,
  LASER_COLOR_BANKS,
  LED_COLOR_BANKS,
  LIGHT_COLOR_BANKS,
  WRISTBAND_MODES,
  type BeamLightColorBankId,
  type CameraPresetId,
  type ConsoleState,
  type DmxGroupId,
  type GoboPatternId,
  type LaserColorBankId,
  type LaserPattern,
  type LedWallColorBankId,
  type MovementPreset,
  type PieceFxConfig,
  type PieceLightMode,
  type PiecePyroMode,
  type VoxelBlock,
  type WristbandModeId,
} from '../types/stage';
import { resolveDmxGroupDefs } from '../stage/dmxGroups';
import { FADE_TIME_OPTIONS } from '../utils/builderProTools';
import {
  MAX_SHOW_DURATION_SEC,
  MIN_CUE_DURATION_SEC,
  applyUniversalCuePatch,
  batchPatchTimelineCues,
  buildAutomationLinePoints,
  buildDisplayTimecodeTracks,
  buildFixtureSections,
  buildMiniClipEvents,
  buildPresetFestivalIntroShow,
  clampCueDurationSec,
  clampLoopBrace,
  composeDurationFromMinSec,
  computeAutoExpandedShowDuration,
  createBatchClipsForTracks,
  createClipForStageTrack,
  duplicateOrPasteTimelineCues,
  extractStageTimecodeTracks,
  filterCueIdsByScope,
  formatCueDurationCompact,
  formatMusicalBeatTime,
  formatSmpteTimecode,
  formatTimecode,
  generateChaseStaggerStarts,
  generateSyntheticWaveformBars,
  getBaseLabelForTrack,
  getBeatGridMarks,
  isCueLockedInShow,
  isCueRowActiveInShow,
  isTrackRowActiveInShow,
  isTrackRowLockedInShow,
  isZoneMutedInShow,
  parseTimecodeShowJson,
  resolveCueTargetIdsForScope,
  resolveEffectiveConsolePatchForCue,
  sanitizePieceFxForCategory,
  snapSubdivisionToDiv,
  snapTimeToBeat,
  snapTimeWithTargets,
  sortTimelineCues,
  splitTimelineCueAtPlayhead,
  type CueSelectionScope,
  type FixtureSectionGroup,
  type SmpteFps,
  type SnapSubdivision,
  type StageTimecodeTrack,
  type TimecodeDisplayFormat,
  type TimecodeShow,
  type TimelineCue,
  type TimelineEditScope,
  type TimelineMarker,
  type TimelineTrackId,
} from '../utils/timecodeEngine';
import { triggerBlobDownload } from '../utils/showRecorder';

export interface TimelinePreviewTriggers {
  triggerFireworks?: boolean;
  triggerStreamers?: boolean;
  triggerHeavyDrop?: boolean;
}

interface TimecodeTimelineModalProps {
  open: boolean;
  show: TimecodeShow;
  blocks: VoxelBlock[];
  consoleState: ConsoleState;
  ledUseMedia: boolean;
  playheadSec: number;
  isPlaying: boolean;
  loopEnabled: boolean;
  syncWithTrack: boolean;
  hasAudioTrack: boolean;
  trackName: string;
  waveformBars: number[] | null;
  onClose: () => void;
  onChangeShow: (next: TimecodeShow) => void;
  onPlayPause: () => void;
  onStop: () => void;
  onSeek: (sec: number) => void;
  onToggleLoop: () => void;
  onToggleSyncWithTrack: () => void;
  onFireCueNow: (cue: TimelineCue) => void;
  onPreviewPatch?: (
    patch: Partial<ConsoleState>,
    ledUseMedia?: boolean,
    triggers?: TimelinePreviewTriggers
  ) => void;
  onQuickPlacePyro?: () => void;
  isRecording?: boolean;
  previewVisible?: boolean;
  onTogglePreview?: () => void;
  onUploadMusic?: (file: File) => void;
}


const MOVEMENT_PRESETS: Array<{ id: MovementPreset; label: string }> = [
  { id: 'sweep', label: 'Sweep' },
  { id: 'circle', label: 'Circle' },
  { id: 'tilt_wave', label: 'Tilt Wave' },
  { id: 'strobe_blast', label: 'Blast' },
  { id: 'center_focus', label: 'Center' },
];

const CAMERA_OPTIONS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'front', label: 'FOH Front' },
  { id: 'foh_wide', label: 'FOH Wide' },
  { id: 'crowd', label: 'Crowd Angle' },
  { id: 'rail', label: 'Rail POV' },
  { id: 'top', label: 'Top Overhead' },
  { id: 'dj', label: 'Stage DJ' },
  { id: 'stage_left', label: 'Stage Left' },
  { id: 'stage_right', label: 'Stage Right' },
  { id: 'low_hero', label: 'Low Hero' },
  { id: 'aerial_corner', label: 'Aerial Corner' },
];

const LASER_SWATCH_IDS: LaserColorBankId[] = [
  'toxic_green',
  'crimson_red',
  'royal_blue',
  'cyber_cyan',
  'uv_purple',
  'gold',
  'white',
  'rainbow',
];

const LIGHT_SWATCH_IDS: BeamLightColorBankId[] = [
  'pure_white',
  'warm_tungsten',
  'ice_blue',
  'deep_red',
  'electric_purple',
  'amber',
  'cyan',
  'color_chase',
];

const LED_SWATCH_IDS: LedWallColorBankId[] = [
  'original',
  'cyber_cyan',
  'crimson_red',
  'toxic_green',
  'electric_purple',
  'pure_white',
  'gold',
  'rgb_spectrum',
];

function TrackIcon({ trackId, className = 'w-3.5 h-3.5' }: { trackId: TimelineTrackId; className?: string }) {
  switch (trackId) {
    case 'lasers':
      return <Zap className={className} />;
    case 'lighting':
      return <Lightbulb className={className} />;
    case 'led':
      return <Monitor className={className} />;
    case 'fx':
      return <Flame className={className} />;
    case 'crowd':
      return <Users className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'master':
    default:
      return <Sliders className={className} />;
  }
}

const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16] as const;

const GROUND_PYRO_TYPES = new Set<string>([
  'flame_jet',
  'flame_cannon',
  'cryo_jet',
  'aurora_cryo_gantry',
  'co2_cryo_bazooka',
  'spark_fountain',
  'plasma_spark_wheel',
]);


const UNIT_LIGHT_MODES: Array<{ id: PieceLightMode; label: string }> = [
  { id: 'beam', label: 'Beam' },
  { id: 'wash', label: 'Wash' },
  { id: 'strobe', label: 'Strobe' },
  { id: 'blinder', label: 'Blinder' },
  { id: 'sweep', label: 'Sweep' },
  { id: 'circle', label: 'Circle' },
];

const UNIT_PYRO_MODES: Array<{ id: PiecePyroMode; label: string }> = [
  { id: 'active', label: 'Fire / Active' },
  { id: 'pulse', label: 'Beat Pulse' },
];

const UNIT_COLOR_SWATCHES: Array<{ hex: string; label: string }> = [
  { hex: '#00f0ff', label: 'Cyan' },
  { hex: '#ff1e42', label: 'Red' },
  { hex: '#10ff70', label: 'Green' },
  { hex: '#a855f7', label: 'UV' },
  { hex: '#fbbf24', label: 'Gold' },
  { hex: '#3b82f6', label: 'Blue' },
  { hex: '#ec4899', label: 'Pink' },
  { hex: '#ffffff', label: 'White' },
];

function getUiCopy(lang: AppLanguage) {
  if (lang === 'ar') {
    return {
      title: 'مونتاج العرض (Timecode)',
      play: 'تشغيل',
      pause: 'إيقاف مؤقت',
      loop: 'تكرار',
      demo: 'عرض جاهز',
      captureLive: 'التقاط الكونسول',
      inShowComponents: 'مكونات العرض:',
      quickFxLabel: 'FX بضغطة واحدة:',
      splitBtn: 'قص',
      allTracksTab: 'المسارات',
      cueSheetTab: 'جدول الكيوز',
      inspectorTab: 'خصائص المقطع',
      selectHint: 'اختر مقطعًا من المسار أو اضغط على أي مؤثر سريع بالأعلى لإضافته وتجربته مباشرة على المسرح.',
      autoPreview: 'معاينة مباشرة',
      previewBtn: 'تجربة على المسرح',
      duplicateBtn: 'نسخ عند المؤشر',
      deleteBtn: 'حذف',
      doneBack: 'العودة للمسارات',
      clipName: 'اسم المقطع',
      startTime: 'البداية',
      clipDur: 'المدة',
      fadeTime: 'التدرّج (Fade)',
      inShowBadge: 'موجود بالمسرح',
      emptyTrackHint: 'اضغط + أو اسحب هنا',
      footerHint: 'Space تشغيل · S قص · M علامة · Ctrl+Z تراجع · اسحب المقاطع أو حوافها.',
      showDuration: 'المدة',
      clearAll: 'مسح الكل',
      beatGrid: 'شبكة الإيقاع',
      waveform: 'موجة الصوت',
      noFixturesPlaced: 'جاهز للبرمجة',
      testFxLive: '🔥 تشغيل الـ FX الآن على المسرح',
      placePyroRigBtn: 'إضافة فوهات النار و Cryo للمسرح (ضغطة واحدة)',
      placePyroShort: 'إضافة أجهزة نار للمسرح',
      noPyroRigWarn: 'المسرح الحالي لا يحتوي بعد على فوهات نار أو Cryo أرضية — أضفها بضغطة واحدة لترى اللهب يشتعل!',
      fxRigReady: 'فوهات النار و Cryo جاهزة على المسرح',
      fxInspectorTitle: 'مؤثرات النار والـ Cryo والألعاب النارية',
      fxHazeLabel: 'كثافة الضباب (Haze)',
      undoBtn: 'تراجع',
      redoBtn: 'إعادة',
      addMarkerBtn: 'علامة',
      trackLockedBanner: 'هذا المسار مقفل — افتح القفل من رأس المسار لتعديل أو تحريك المقاطع.',
      goBtn: 'GO',
      emptyCueSheet: 'لا توجد مقاطع مبرمجة بعد. أضف مكونات أو اضغط "عرض جاهز".',
      colTime: 'التوقيت',
      colTrack: 'المسار',
      colName: 'الكيو',
      colDur: 'المدة',
      colFade: 'تدرّج',
      colActions: 'تشغيل',
      clockModeHint: 'انقر للتبديل بين SMPTE و Beats و Seconds',
      multiSelectBtn: 'تحديد متعدد',
      selectAllBtn: 'تحديد الكل',
      selectLasersBtn: 'كل الليزر',
      selectLightsBtn: 'كل الإضاءة / Blinder',
      selectPyroBtn: 'كل الناريات',
      clearSelBtn: 'إلغاء التحديد',
      addAllLasers: '+ كل الليزرات',
      addAllLights: '+ كل الإضاءة',
      addAllStage: '+ كل المسرح',
      batchEditorTitle: 'تعديل جماعي للمقاطع المحددة',
      previewAllBtn: 'معاينة الكل على المسرح',
      fxBtn: {
        fireworks: '🎆 ألعاب نارية',
        flames: '🔥 نافورات نار',
        flameCannon: '🌋 مدفع النار',
        cryo: '❄️ غاز Cryo',
        sparks: '✨ شرار بارد',
        streamers: '🎉 كونفيتي / شرائط',
        waterfall: '🌟 شلال ناري',
        smoke: '💨 دخان كثيف',
      },
    };
  }
  if (lang === 'fr') {
    return {
      title: 'TIMECODE STUDIO PRO',
      play: 'LIRE',
      pause: 'PAUSE',
      loop: 'Boucle',
      demo: 'Démo',
      captureLive: 'Capturer',
      inShowComponents: 'Composants :',
      quickFxLabel: 'FX en 1 clic :',
      splitBtn: 'Couper',
      allTracksTab: 'Pistes',
      cueSheetTab: 'Feuille Cues',
      inspectorTab: 'Réglages Clip',
      selectHint: 'Sélectionnez un clip, glissez-le sur la piste, ou cliquez sur un bouton FX ci-dessus pour l’ajouter et le déclencher sur scène.',
      autoPreview: 'Aperçu 3D auto',
      previewBtn: 'Tester sur scène',
      duplicateBtn: 'Dupliquer ici',
      deleteBtn: 'Supprimer',
      doneBack: 'Retour Pistes',
      clipName: 'Nom du clip',
      startTime: 'Début',
      clipDur: 'Durée',
      fadeTime: 'Fondu (Fade)',
      inShowBadge: 'Sur scène',
      emptyTrackHint: 'Cliquer + pour ajouter',
      footerHint: 'Espace Lecture · S Couper · M Marqueur · Ctrl+Z Annuler · Glissez clips & bords.',
      showDuration: 'Durée',
      clearAll: 'Tout effacer',
      beatGrid: 'Grille BPM',
      waveform: 'Forme MP3',
      noFixturesPlaced: 'Prêt à programmer',
      testFxLive: '🔥 Déclencher ce FX sur scène',
      placePyroRigBtn: 'Placer Jets de Feu & Cryo sur Scène (1 Clic)',
      placePyroShort: '+ Rig Feu/Cryo',
      noPyroRigWarn: 'Aucune buse feu/cryo sur cette scène — ajoutez-les en 1 clic pour voir les flammes en 3D !',
      fxRigReady: 'Équipements Pyro/Cryo actifs sur scène',
      fxInspectorTitle: 'Flammes, Pyro, Cryo & Fumée',
      fxHazeLabel: 'Densité Brume (Haze)',
      undoBtn: 'Annuler',
      redoBtn: 'Rétablir',
      addMarkerBtn: 'Marqueur',
      trackLockedBanner: 'Piste verrouillée — déverrouillez-la pour modifier ce clip.',
      goBtn: 'GO',
      emptyCueSheet: 'Aucun cue programmé pour le moment.',
      colTime: 'Temps',
      colTrack: 'Piste',
      colName: 'Cue',
      colDur: 'Durée',
      colFade: 'Fondu',
      colActions: 'Action',
      clockModeHint: 'Cliquer pour changer SMPTE / Beats / Secondes',
      multiSelectBtn: 'Multi-Sélect',
      selectAllBtn: 'Tout sél.',
      selectLasersBtn: 'Tous Lasers',
      selectLightsBtn: 'Tous Blinders/Lyres',
      selectPyroBtn: 'Toute Pyro',
      clearSelBtn: 'Effacer sél.',
      addAllLasers: '+ Tous Lasers',
      addAllLights: '+ Toutes Lumières',
      addAllStage: '+ Toute Scène',
      batchEditorTitle: 'Édition Groupée',
      previewAllBtn: 'Aperçu Global Scène',
      fxBtn: {
        fireworks: '🎆 Feux Artifice',
        flames: '🔥 Jets Flammes',
        flameCannon: '🌋 Canon Flamme',
        cryo: '❄️ Jet CO2 Cryo',
        sparks: '✨ Étincelles',
        streamers: '🎉 Confettis',
        waterfall: '🌟 Cascade Pyro',
        smoke: '💨 Méga Fumée',
      },
    };
  }
  if (lang === 'de') {
    return {
      title: 'TIMECODE STUDIO PRO',
      play: 'PLAY',
      pause: 'PAUSE',
      loop: 'Loop',
      demo: 'Demo',
      captureLive: 'Konsole erfassen',
      inShowComponents: 'Komponenten:',
      quickFxLabel: '1-Klick FX:',
      splitBtn: 'Teilen',
      allTracksTab: 'Spuren',
      cueSheetTab: 'Cue-Liste',
      inspectorTab: 'Clip-Parameter',
      selectHint: 'Clip wählen, verschieben, zuschneiden oder oben direkt einen 1-Klick-FX auf der Bühne testen.',
      autoPreview: 'Live-Vorschau',
      previewBtn: 'Auf Bühne testen',
      duplicateBtn: 'Hier duplizieren',
      deleteBtn: 'Löschen',
      doneBack: 'Zurück zu Spuren',
      clipName: 'Clip-Name',
      startTime: 'Start',
      clipDur: 'Dauer',
      fadeTime: 'Überblendung',
      inShowBadge: 'Auf Bühne',
      emptyTrackHint: '+ Tippen',
      footerHint: 'Space Play · S Teilen · M Marker · Ctrl+Z Undo · Clips & Ränder ziehen.',
      showDuration: 'Dauer',
      clearAll: 'Alle löschen',
      beatGrid: 'Beat-Raster',
      waveform: 'MP3-Welle',
      noFixturesPlaced: 'Programmierbar',
      testFxLive: '🔥 FX jetzt auf Bühne zünden',
      placePyroRigBtn: 'Feuer- & Cryo-Rig auf Bühne setzen (1 Klick)',
      placePyroShort: '+ Feuer-Rig',
      noPyroRigWarn: 'Noch keine Feuer-/Cryo-Düsen auf der Bühne — mit 1 Klick platzieren!',
      fxRigReady: 'Bühnen-FX-Geräte einsatzbereit',
      fxInspectorTitle: 'Pyro, Flammen, Cryo & Nebel',
      fxHazeLabel: 'Haze-Dichte',
      undoBtn: 'Rückgängig',
      redoBtn: 'Wiederholen',
      addMarkerBtn: 'Marker',
      trackLockedBanner: 'Spur gesperrt — zum Bearbeiten erst entsperren.',
      goBtn: 'GO',
      emptyCueSheet: 'Noch keine Cues programmiert.',
      colTime: 'Zeit',
      colTrack: 'Spur',
      colName: 'Cue',
      colDur: 'Dauer',
      colFade: 'Fade',
      colActions: 'Aktion',
      clockModeHint: 'Klicken für SMPTE / Beats / Sekunden',
      multiSelectBtn: 'Mehrfachauswahl',
      selectAllBtn: 'Alle wählen',
      selectLasersBtn: 'Alle Laser',
      selectLightsBtn: 'Alle Blinder/Licht',
      selectPyroBtn: 'Alle Pyro',
      clearSelBtn: 'Auswahl aufheben',
      addAllLasers: '+ Alle Laser',
      addAllLights: '+ Alle Lichter',
      addAllStage: '+ Ganze Bühne',
      batchEditorTitle: 'Stapel-Editor',
      previewAllBtn: 'Alle auf Bühne testen',
      fxBtn: {
        fireworks: '🎆 Feuerwerk',
        flames: '🔥 Flammenjets',
        flameCannon: '🌋 Feuerkanone',
        cryo: '❄️ CO2-Cryo',
        sparks: '✨ Kaltfunken',
        streamers: '🎉 Konfetti',
        waterfall: '🌟 Wasserfall',
        smoke: '💨 Mega-Nebel',
      },
    };
  }
  return {
    title: 'TIMECODE STUDIO PRO',
    play: 'PLAY',
    pause: 'PAUSE',
    loop: 'Loop',
    demo: 'Demo Intro',
    captureLive: 'Capture',
    inShowComponents: 'Components:',
    quickFxLabel: '1-Tap FX:',
    splitBtn: 'Split',
    allTracksTab: 'Tracks',
    cueSheetTab: 'Cue Sheet',
    inspectorTab: 'Clip Editor',
    selectHint: 'Select any clip to drag/trim, or tap any 1-Tap FX button above to drop & blast fire, cryo, or fireworks on stage.',
    autoPreview: 'Auto 3D Preview',
    previewBtn: 'Preview on Stage',
    duplicateBtn: 'Duplicate Here',
    deleteBtn: 'Delete',
    doneBack: 'Back to Tracks',
    clipName: 'Clip Label',
    startTime: 'Start',
    clipDur: 'Duration',
    fadeTime: 'Fade',
    inShowBadge: 'On Stage',
    emptyTrackHint: 'Tap + to add',
    footerHint: 'Space Play · S Split · M Marker · Ctrl+Z Undo · Drag clips or trim edges.',
    showDuration: 'Dur',
    clearAll: 'Clear All',
    beatGrid: 'Beat Grid',
    waveform: 'MP3 Waveform',
    noFixturesPlaced: 'Ready to cue',
    testFxLive: '🔥 Test FX Live on Stage',
    placePyroRigBtn: 'Add Fire & Cryo Rig to Stage (1-Click)',
    placePyroShort: '+ Fire Rig',
    noPyroRigWarn: 'No ground flame or cryo fixtures are placed on this stage yet — add a front-stage rig in 1 click!',
    fxRigReady: 'Stage Pyro & Cryo fixtures active',
    fxInspectorTitle: 'Pyro, Flames, Cryo & Smoke FX',
    fxHazeLabel: 'Haze Density',
    undoBtn: 'Undo',
    redoBtn: 'Redo',
    addMarkerBtn: 'Marker',
    trackLockedBanner: 'Track is locked — unlock the track header to edit or move this clip.',
    goBtn: 'GO',
    emptyCueSheet: 'No cues programmed yet. Add component clips or load the Demo Intro.',
    colTime: 'Timecode',
    colTrack: 'Track',
    colName: 'Cue Name',
    colDur: 'Dur',
    colFade: 'Fade',
    colActions: 'Go',
    clockModeHint: 'Click to cycle SMPTE 30fps / Musical Beats / Seconds',
    multiSelectBtn: 'Multi-Select',
    selectAllBtn: 'Select All',
    selectLasersBtn: 'All Lasers',
    selectLightsBtn: 'All Lights / Blinders',
    selectPyroBtn: 'All Pyro',
    clearSelBtn: 'Clear',
    addAllLasers: '+ All Lasers',
    addAllLights: '+ All Lights',
    addAllStage: '+ All Stage',
    batchEditorTitle: 'Batch Multi-Select Editor',
    previewAllBtn: 'Preview All Live',
    fxBtn: {
      fireworks: '🎆 Fireworks',
      flames: '🔥 Flame Jets',
      flameCannon: '🌋 Flame Cannon',
      cryo: '❄️ CO2 Cryo',
      sparks: '✨ Cold Sparks',
      streamers: '🎉 Confetti',
      waterfall: '🌟 Waterfall',
      smoke: '💨 Mega Smoke',
    },
  };
}

export const TimecodeTimelineModal: React.FC<TimecodeTimelineModalProps> = ({
  open,
  show,
  blocks,
  consoleState,
  ledUseMedia,
  playheadSec,
  isPlaying,
  loopEnabled,
  syncWithTrack,
  hasAudioTrack,
  trackName,
  waveformBars,
  onClose,
  onChangeShow,
  onPlayPause,
  onStop,
  onSeek,
  onToggleLoop,
  onToggleSyncWithTrack,
  onFireCueNow,
  onPreviewPatch,
  onQuickPlacePyro,
  isRecording = false,
  previewVisible = false,
  onTogglePreview,
  onUploadMusic,
}) => {
  const { language } = useI18n();
  const ui = getUiCopy(language);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapSubdiv, setSnapSubdiv] = useState<SnapSubdivision>('half');
  const [followPlayhead, setFollowPlayhead] = useState(true);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [timeFormat, setTimeFormat] = useState<TimecodeDisplayFormat>('smpte');
  const [viewMode, setViewMode] = useState<'tracks' | 'cuesheet'>('tracks');
  const [selectedCueIds, setSelectedCueIds] = useState<string[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState<boolean>(false);
  const [editScope, setEditScope] = useState<TimelineEditScope>('single');
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const [phaserOpen, setPhaserOpen] = useState<boolean>(false);
  const [phaserCfg, setPhaserCfg] = useState<PhaserConfig>(DEFAULT_PHASER_CONFIG);
  const [clipboardCues, setClipboardCues] = useState<TimelineCue[]>([]);
  const [chaseReverse, setChaseReverse] = useState<boolean>(false);
  const [orientationMode, setOrientationMode] = useState<'portrait' | 'landscape'>(() =>
    typeof window !== 'undefined' && window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
  );
  const [paletteCollapsed, setPaletteCollapsed] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [durationUnit, setDurationUnit] = useState<DurationInputUnit>('sec');
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [dragTimeHud, setDragTimeHud] = useState<{
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [longPressMenu, setLongPressMenu] = useState<{
    cueId: string;
    rect: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const [dragGhost, setDragGhost] = useState<{
    item: CuePaletteItem;
    trackKey: string;
    trackLabel: string;
    startSec: number;
    pointerX: number;
    pointerY: number;
  } | null>(null);
  const [autoPreview, setAutoPreview] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [durationModalCueId, setDurationModalCueId] = useState<string | null>(null);
  const [durationDraftExactSec, setDurationDraftExactSec] = useState<number>(2.5);
  const [durationDraftStartSec, setDurationDraftStartSec] = useState<number>(0);
  const [durationDraftFadeInSec, setDurationDraftFadeInSec] = useState<number>(0);
  const [durationDraftFadeOutSec, setDurationDraftFadeOutSec] = useState<number>(0);
  const [hoverMoveTrackKey, setHoverMoveTrackKey] = useState<string | null>(null);
  const [bpmDraft, setBpmDraft] = useState<string>(String(Math.round(show.bpm)));
  const [confirmAction, setConfirmAction] = useState<'clear_all' | 'auto_cue' | 'demo' | null>(null);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [markerDraftLabel, setMarkerDraftLabel] = useState<string>('');
  const [markerDraftColor, setMarkerDraftColor] = useState<string>('#22d3ee');
  const [cueSheetQuery, setCueSheetQuery] = useState<string>('');
  const [cueSheetTrackFilter, setCueSheetTrackFilter] = useState<string>('all');
  const importRef = useRef<HTMLInputElement | null>(null);
  const audioImportRef = useRef<HTMLInputElement | null>(null);
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const laneRefsMap = useRef<Map<string, HTMLDivElement>>(new Map());
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const didDragClipRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const undoStackRef = useRef<TimecodeShow[]>([]);
  const redoStackRef = useRef<TimecodeShow[]>([]);
  const showRef = useRef(show);
  showRef.current = show;
  const selectedCueId = selectedCueIds.length === 1 ? selectedCueIds[0] : null;
  const setSelectedCueId = (id: string | null) => {
    setSelectedCueIds(id ? [id] : []);
  };
  const selectedCueIdRef = useRef(selectedCueId);
  selectedCueIdRef.current = selectedCueId;
  const selectedCueIdsRef = useRef(selectedCueIds);
  selectedCueIdsRef.current = selectedCueIds;
  const editScopeRef = useRef<TimelineEditScope>(editScope);
  editScopeRef.current = editScope;
  const stageTracksRef = useRef<StageTimecodeTrack[]>([]);
  const clipboardCuesRef = useRef(clipboardCues);
  clipboardCuesRef.current = clipboardCues;
  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;
  const onPlayPauseRef = useRef(onPlayPause);
  onPlayPauseRef.current = onPlayPause;
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const commitShowRef = useRef<(next: TimecodeShow, recordHistory?: boolean) => void>(() => {});
  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});

  const openDurationModalForCue = (cue: TimelineCue) => {
    const rawSec = cue.durationSec ?? 2.5;
    setSelectedCueIds([cue.id]);
    setDurationDraftStartSec(cue.timeSec);
    setDurationDraftExactSec(rawSec);
    setDurationDraftFadeInSec(cue.fadeSec ?? 0);
    setDurationDraftFadeOutSec(cue.fadeOutSec ?? 0);
    setDurationModalCueId(cue.id);
  };

  const openInspectorForCue = (cue: TimelineCue) => {
    setSelectedCueIds([cue.id]);
    setInspectorOpen(true);
  };

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    let lastVpLandscape = window.innerWidth > window.innerHeight;
    const syncOrientationFromDevice = () => {
      const apiType = screen?.orientation?.type;
      const vpLandscape = window.innerWidth > window.innerHeight;
      if (apiType?.startsWith('landscape') && vpLandscape) {
        lastVpLandscape = true;
        setOrientationMode('landscape');
      } else if (apiType?.startsWith('portrait') && !vpLandscape) {
        lastVpLandscape = false;
        setOrientationMode('portrait');
      } else {
        lastVpLandscape = vpLandscape;
        setOrientationMode(vpLandscape ? 'landscape' : 'portrait');
      }
    };
    const syncOnResize = () => {
      const vpLandscape = window.innerWidth > window.innerHeight;
      if (vpLandscape !== lastVpLandscape) {
        lastVpLandscape = vpLandscape;
        setOrientationMode(vpLandscape ? 'landscape' : 'portrait');
      }
    };
    const orientationApi = screen?.orientation;
    orientationApi?.addEventListener?.('change', syncOrientationFromDevice);
    window.addEventListener('resize', syncOnResize);
    return () => {
      orientationApi?.removeEventListener?.('change', syncOrientationFromDevice);
      window.removeEventListener('resize', syncOnResize);
    };
  }, [open]);

  const handleToggleOrientation = async () => {
    const next: 'portrait' | 'landscape' = orientationMode === 'landscape' ? 'portrait' : 'landscape';
    setOrientationMode(next);
    try {
      const orientationApi = screen?.orientation as (ScreenOrientation & { lock?: (mode: string) => Promise<void> }) | undefined;
      if (orientationApi?.lock) {
        await orientationApi.lock(next);
      }
    } catch {
      // Desktop browsers or locked webviews gracefully keep the responsive layout toggle
    }
  };

  const toggleZoneKey = (trackKey: string) => {
    const curShow = showRef.current;
    const existing = curShow.mutedZoneKeys ?? [];
    const next = existing.includes(trackKey)
      ? existing.filter((k) => k !== trackKey)
      : [...existing, trackKey];
    commitShow({ ...curShow, mutedZoneKeys: next });
  };

  const handlePaletteQuickAdd = (item: CuePaletteItem) => {
    const curShow = showRef.current;
    const matchTrack =
      displayTracks.find((tr) => tr.trackId === item.preferredTrack && Boolean(tr.blockId)) ??
      displayTracks.find((tr) => tr.trackId === item.preferredTrack) ??
      displayTracks.find((tr) =>
        item.preferredTrack === 'lasers' ? tr.fxCategory === 'laser' : tr.fxCategory === 'light'
      ) ??
      displayTracks[0];
    if (!matchTrack) return;
    if (isTrackRowLockedInShow(curShow, matchTrack.key, matchTrack.trackId)) return;
    const newCue = buildCueFromPaletteItem(
      item,
      matchTrack,
      playheadRef.current,
      curShow.bpm,
      curShow.durationSec,
      snapEnabled
    );
    const nextDur = computeAutoExpandedShowDuration(
      curShow.durationSec,
      newCue.timeSec,
      newCue.durationSec ?? item.defaultDurationSec
    );
    commitShow({
      ...curShow,
      durationSec: nextDur,
      cues: sortTimelineCues([...curShow.cues, newCue]),
    });
    setSelectedCueIds([newCue.id]);
  };

  const handlePaletteDragStart = (item: CuePaletteItem, e: React.PointerEvent<HTMLElement>) => {
    const startX = e.clientX;
    const startY = e.clientY;
    let activeDrag = false;
    let lastGhost: { track: StageTimecodeTrack; startSec: number } | null = null;

    const findTrackUnderPointer = (cx: number, cy: number): StageTimecodeTrack | null => {
      for (const tr of displayTracks) {
        const el = laneRefsMap.current.get(tr.key);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (cy >= rect.top - 4 && cy <= rect.bottom + 4 && cx >= rect.left - 12 && cx <= rect.right + 12) {
          return tr;
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      if (!activeDrag) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        activeDrag = true;
      }
      const tr = findTrackUnderPointer(ev.clientX, ev.clientY);
      if (tr) {
        const areaRect = tracksAreaRef.current?.getBoundingClientRect();
        const frac = areaRect
          ? Math.max(0, Math.min(1, (ev.clientX - areaRect.left) / Math.max(1, areaRect.width)))
          : 0;
        const curShow = showRef.current;
        const curDur = Math.max(8, curShow.durationSec);
        const snapped = snapDroppedTimeSec(
          frac * curDur,
          curShow.bpm,
          curDur,
          snapEnabled && snapSubdiv !== 'off' && !ev.altKey,
          item.defaultDurationSec,
          Math.max(0.25, snapSubdivisionToDiv(snapSubdiv) || 2)
        );
        lastGhost = { track: tr, startSec: snapped };
        setDragGhost({
          item,
          trackKey: tr.key,
          trackLabel: tr.label,
          startSec: snapped,
          pointerX: ev.clientX,
          pointerY: ev.clientY,
        });
      } else {
        lastGhost = null;
        setDragGhost({
          item,
          trackKey: '',
          trackLabel: '',
          startSec: 0,
          pointerX: ev.clientX,
          pointerY: ev.clientY,
        });
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onUp = () => {
      cleanup();
      setDragGhost(null);
      if (
        activeDrag &&
        lastGhost &&
        !isTrackRowLockedInShow(showRef.current, lastGhost.track.key, lastGhost.track.trackId)
      ) {
        const curShow = showRef.current;
        const newCue = buildCueFromPaletteItem(
          item,
          lastGhost.track,
          lastGhost.startSec,
          curShow.bpm,
          curShow.durationSec,
          snapEnabled
        );
        const nextDur = computeAutoExpandedShowDuration(
          curShow.durationSec,
          newCue.timeSec,
          newCue.durationSec ?? item.defaultDurationSec
        );
        commitShow({
          ...curShow,
          durationSec: nextDur,
          cues: sortTimelineCues([...curShow.cues, newCue]),
        });
        setSelectedCueIds([newCue.id]);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const applyClipDurationSec = (cueId: string, rawSec: number, forceSingle = false) => {
    const curShow = showRef.current;
    const target = curShow.cues.find((c) => c.id === cueId);
    if (!target || isCueLockedInShow(curShow, target)) return;
    const clamped = clampCueDurationSec(rawSec);
    const targetIds = forceSingle
      ? [cueId]
      : resolveCueTargetIdsForScope({
          activeCueId: cueId,
          selectedCueIds: selectedCueIdsRef.current,
          show: curShow,
          stageTracks: stageTracksRef.current,
          scope: editScopeRef.current,
        });
    const { show: nextShow } = applyUniversalCuePatch(
      curShow,
      targetIds.length > 0 ? targetIds : [cueId],
      (c) => ({ ...c, durationSec: clamped })
    );
    commitShow(nextShow);
  };

  const commitShow = (nextShow: TimecodeShow, recordHistory = true) => {
    if (recordHistory) {
      undoStackRef.current = [...undoStackRef.current.slice(-29), showRef.current];
      redoStackRef.current = [];
      setUndoCount(undoStackRef.current.length);
      setRedoCount(0);
    }
    onChangeShow(nextShow);
  };

  const handleUndo = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current = [...redoStackRef.current.slice(-29), showRef.current];
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    onChangeShow(prev);
  };

  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current = [...undoStackRef.current.slice(-29), showRef.current];
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    onChangeShow(next);
  };
  commitShowRef.current = commitShow;
  undoRef.current = handleUndo;
  redoRef.current = handleRedo;

  const stageTracks = useMemo(() => extractStageTimecodeTracks(blocks, true), [blocks]);
  stageTracksRef.current = stageTracks;
  const displayTracks = useMemo(
    () => buildDisplayTimecodeTracks(stageTracks, show.cues),
    [stageTracks, show.cues]
  );
  const placedUnitTracks = useMemo(
    () => stageTracks.filter((tr) => Boolean(tr.blockId)),
    [stageTracks]
  );
  const fixtureSections = useMemo(
    () => buildFixtureSections(displayTracks, show),
    [displayTracks, show]
  );
  const sectionByBlockType = useMemo(() => {
    const map = new Map<string, FixtureSectionGroup>();
    for (const sec of fixtureSections) {
      if (sec.blockType) map.set(sec.blockType, sec);
    }
    return map;
  }, [fixtureSections]);
  const stageTrackByBlockId = useMemo(() => {
    const map = new Map<string, StageTimecodeTrack>();
    for (const tr of stageTracks) {
      if (tr.blockId) map.set(tr.blockId, tr);
    }
    return map;
  }, [stageTracks]);
  const groundPyroCount = useMemo(
    () => blocks.filter((b) => GROUND_PYRO_TYPES.has(b.type)).length,
    [blocks]
  );

  const bars = useMemo(() => {
    if (waveformBars && waveformBars.length >= 16) return waveformBars;
    return generateSyntheticWaveformBars(480, show.bpm, show.durationSec);
  }, [waveformBars, show.bpm, show.durationSec]);

  useEffect(() => {
    setBpmDraft(String(Math.round(show.bpm)));
  }, [show.bpm]);

  useEffect(() => {
    if (!open || !isPlaying || !followPlayhead || timelineZoom <= 1) return;
    const scroller = timelineScrollRef.current;
    const area = tracksAreaRef.current;
    if (!scroller || !area) return;
    const areaW = area.scrollWidth;
    if (areaW <= 0) return;
    const headerW = scroller.clientWidth < 640 ? 166 : 208;
    const playheadX = (playheadSec / Math.max(8, show.durationSec)) * areaW;
    const viewW = Math.max(120, scroller.clientWidth - headerW);
    const leftEdge = scroller.scrollLeft;
    const rightEdge = leftEdge + viewW;
    if (playheadX > rightEdge - 48 || playheadX < leftEdge + 24) {
      scroller.scrollLeft = Math.max(0, playheadX - viewW * 0.25);
    }
  }, [open, isPlaying, followPlayhead, timelineZoom, playheadSec, show.durationSec]);

  useEffect(() => {
    if (!open) return;
    const scroller = timelineScrollRef.current;
    if (!scroller) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const dir: 1 | -1 = ev.deltaY < 0 ? 1 : -1;
      setTimelineZoom((prev) => {
        const idx = ZOOM_STEPS.findIndex((z) => z === prev);
        const cur = idx === -1 ? 0 : idx;
        const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, cur + dir));
        return ZOOM_STEPS[nextIdx];
      });
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const curShow = showRef.current;
      const curDur = Math.max(8, curShow.durationSec);

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redoRef.current();
        } else {
          undoRef.current();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoRef.current();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        onPlayPauseRef.current();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSeekRef.current(Math.max(0, Math.round((playheadRef.current - (e.shiftKey ? 1 : 0.25)) * 100) / 100));
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSeekRef.current(Math.min(curDur, Math.round((playheadRef.current + (e.shiftKey ? 1 : 0.25)) * 100) / 100));
        return;
      }
      if (!mod && e.key.toLowerCase() === 's') {
        const sel = curShow.cues.find((c) => c.id === selectedCueIdRef.current);
        if (!sel || isCueLockedInShow(curShow, sel)) return;
        const split = splitTimelineCueAtPlayhead(sel, playheadRef.current);
        if (!split) return;
        e.preventDefault();
        const [left, right] = split;
        commitShowRef.current({
          ...curShow,
          cues: sortTimelineCues([...curShow.cues.filter((c) => c.id !== sel.id), left, right]),
        });
        setSelectedCueId(right.id);
        return;
      }
      if (!mod && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const markers = curShow.markers ?? [];
        const palette = ['#22d3ee', '#f59e0b', '#fb7185', '#a855f7', '#34d399'];
        const t = Math.max(0, Math.min(curDur, Math.round(playheadRef.current * 100) / 100));
        const filtered = markers.filter((m) => Math.abs(m.timeSec - t) > 0.15);
        const nextMarker: TimelineMarker = {
          id: `mk-${Date.now().toString(36)}`,
          timeSec: t,
          label: `CUE ${markers.length + 1}`,
          color: palette[markers.length % palette.length],
        };
        commitShowRef.current({
          ...curShow,
          markers: [...filtered, nextMarker].sort((a, b) => a.timeSec - b.timeSec),
        });
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedCueIds(curShow.cues.map((c) => c.id));
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        const selSet = new Set(selectedCueIdsRef.current);
        const copied = curShow.cues.filter((c) => selSet.has(c.id));
        if (copied.length > 0) {
          e.preventDefault();
          setClipboardCues(copied);
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        if (clipboardCuesRef.current.length > 0) {
          e.preventDefault();
          const { show: pastedShow, createdIds } = duplicateOrPasteTimelineCues(
            curShow,
            clipboardCuesRef.current,
            playheadRef.current
          );
          if (createdIds.length > 0) {
            commitShowRef.current(pastedShow);
            setSelectedCueIds(createdIds);
          }
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        const selSet = new Set(selectedCueIdsRef.current);
        const targets = curShow.cues.filter((c) => selSet.has(c.id));
        if (targets.length > 0) {
          e.preventDefault();
          const lastEnd = Math.max(
            ...targets.map((c) => c.timeSec + Math.max(MIN_CUE_DURATION_SEC, c.durationSec ?? 2.5))
          );
          const { show: dupShow, createdIds } = duplicateOrPasteTimelineCues(
            curShow,
            targets,
            Math.min(curDur, lastEnd)
          );
          if (createdIds.length > 0) {
            commitShowRef.current(dupShow);
            setSelectedCueIds(createdIds);
          }
        }
        return;
      }
      if (e.key === 'Escape' && selectedCueIdsRef.current.length > 0) {
        e.preventDefault();
        setSelectedCueIds([]);
        return;
      }
      if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) {
        const selIds = selectedCueIdsRef.current;
        if (selIds.length === 0) return;
        const selSet = new Set(selIds);
        const deletable = curShow.cues.filter(
          (c) => selSet.has(c.id) && !isCueLockedInShow(curShow, c)
        );
        if (deletable.length === 0) return;
        const delSet = new Set(deletable.map((c) => c.id));
        e.preventDefault();
        commitShowRef.current({
          ...curShow,
          cues: curShow.cues.filter((c) => !delSet.has(c.id)),
        });
        setSelectedCueIds((prev) => prev.filter((id) => !delSet.has(id)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const duration = Math.max(8, show.durationSec);
  const playheadPct = Math.max(0, Math.min(100, (playheadSec / duration) * 100));
  const beatGrid = getBeatGridMarks(duration, show.bpm, timelineZoom);
  const activeFps: SmpteFps = show.smpteFps ?? 30;
  const automationLinePoints = useMemo(
    () => buildAutomationLinePoints(show.cues, duration),
    [show.cues, duration]
  );
  const loopBounds = useMemo(
    () =>
      clampLoopBrace(
        show.loopStartSec ?? 0,
        show.loopEndSec ?? duration,
        duration,
        0.5
      ),
    [show.loopStartSec, show.loopEndSec, duration]
  );
  const hasCustomLoopBrace =
    typeof show.loopStartSec === 'number' || typeof show.loopEndSec === 'number';
  const loopStartPct = (loopBounds.startSec / duration) * 100;
  const loopEndPct = (loopBounds.endSec / duration) * 100;

  const snapTargets = useMemo(() => {
    const pts: number[] = [];
    for (const mk of show.markers ?? []) pts.push(mk.timeSec);
    for (const c of show.cues) {
      pts.push(c.timeSec);
      pts.push(c.timeSec + clampCueDurationSec(c.durationSec ?? 2.5));
    }
    return pts;
  }, [show.markers, show.cues]);

  const snapSec = (raw: number, bypassSnap = false, excludeIds?: Set<string>): number => {
    if (!snapEnabled || snapSubdiv === 'off' || bypassSnap) {
      return Math.max(0, Math.min(duration, Math.round(raw * 100) / 100));
    }
    const filteredTargets = excludeIds
      ? (() => {
          const pts: number[] = [];
          for (const mk of show.markers ?? []) pts.push(mk.timeSec);
          for (const c of show.cues) {
            if (excludeIds.has(c.id)) continue;
            pts.push(c.timeSec);
            pts.push(c.timeSec + clampCueDurationSec(c.durationSec ?? 2.5));
          }
          return pts;
        })()
      : snapTargets;
    return Math.max(
      0,
      Math.min(duration, snapTimeWithTargets(raw, show.bpm, snapSubdiv, filteredTargets, 0.22))
    );
  };

  const formatClock = (sec: number): string => {
    if (timeFormat === 'smpte') return formatSmpteTimecode(sec, activeFps);
    if (timeFormat === 'beats') return formatMusicalBeatTime(sec, show.bpm);
    return formatTimecode(sec);
  };

  const cycleTimeFormat = () => {
    setTimeFormat((prev) => (prev === 'smpte' ? 'beats' : prev === 'beats' ? 'seconds' : 'smpte'));
  };

  const selectedCue = show.cues.find((c) => c.id === selectedCueId) ?? null;
  const selectedTrackLocked = selectedCue ? isCueLockedInShow(show, selectedCue) : false;

  const selectedEffectivePatch: Partial<ConsoleState> = selectedCue
    ? resolveEffectiveConsolePatchForCue(selectedCue)
    : {};

  const getSnappedPlayhead = () =>
    snapEnabled && snapSubdiv !== 'off'
      ? Math.min(duration, snapTimeToBeat(playheadSec, show.bpm, snapSubdivisionToDiv(snapSubdiv) || 2))
      : Math.round(playheadSec * 100) / 100;

  const toggleRowFlag = (
    key: 'mutedRowKeys' | 'soloRowKeys' | 'lockedRowKeys',
    rowKey: string,
    trackId: TimelineTrackId
  ) => {
    const legacyKey =
      key === 'mutedRowKeys'
        ? 'mutedTracks'
        : key === 'soloRowKeys'
        ? 'soloTracks'
        : 'lockedTracks';
    const curShow = showRef.current;
    const existingRows = curShow[key] ?? [];
    const existingLegacy = curShow[legacyKey] ?? [];
    const currentlyActive = existingRows.includes(rowKey) || existingLegacy.includes(trackId);
    const nextRows = currentlyActive
      ? existingRows.filter((k) => k !== rowKey)
      : existingRows.includes(rowKey)
      ? existingRows
      : [...existingRows, rowKey];
    const nextLegacy = existingLegacy.includes(trackId)
      ? existingLegacy.filter((t) => t !== trackId)
      : existingLegacy;
    const nextPatch: Partial<TimecodeShow> = {
      [key]: nextRows,
      [legacyKey]: nextLegacy,
    };
    if (key === 'mutedRowKeys' && currentlyActive && curShow.mutedZoneKeys?.includes(rowKey)) {
      nextPatch.mutedZoneKeys = curShow.mutedZoneKeys.filter((k) => k !== rowKey);
    }
    commitShow({ ...curShow, ...nextPatch });
  };

  const handleAddMarker = () => {
    const markers = show.markers ?? [];
    const palette = ['#22d3ee', '#f59e0b', '#fb7185', '#a855f7', '#34d399'];
    const t = getSnappedPlayhead();
    const filtered = markers.filter((m) => Math.abs(m.timeSec - t) > 0.15);
    const nextMarker: TimelineMarker = {
      id: `mk-${Date.now().toString(36)}`,
      timeSec: t,
      label: `CUE ${markers.length + 1}`,
      color: palette[markers.length % palette.length],
    };
    commitShow({
      ...show,
      markers: [...filtered, nextMarker].sort((a, b) => a.timeSec - b.timeSec),
    });
  };

  const handleDeleteMarker = (id: string) => {
    commitShow({
      ...show,
      markers: (show.markers ?? []).filter((m) => m.id !== id),
    });
    if (editingMarkerId === id) setEditingMarkerId(null);
  };

  const openMarkerEditor = (mk: TimelineMarker) => {
    setEditingMarkerId(mk.id);
    setMarkerDraftLabel(mk.label);
    setMarkerDraftColor(mk.color);
  };

  const handleSaveMarkerEdit = () => {
    if (!editingMarkerId) return;
    const trimmed = markerDraftLabel.trim().slice(0, 20);
    commitShow({
      ...show,
      markers: (show.markers ?? []).map((m) =>
        m.id === editingMarkerId
          ? { ...m, label: trimmed || m.label, color: markerDraftColor }
          : m
      ),
    });
    setEditingMarkerId(null);
  };

  const startMarkerDrag = (e: React.PointerEvent<HTMLDivElement>, mk: TimelineMarker) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const startX = e.clientX;
    let moved = false;
    const initialSnapshot = showRef.current;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) < 5) return;
      if (!moved) {
        moved = true;
        undoStackRef.current = [...undoStackRef.current.slice(-29), initialSnapshot];
        redoStackRef.current = [];
        setUndoCount(undoStackRef.current.length);
        setRedoCount(0);
      }
      const nextT = clientXToTime(ev.clientX, snapEnabled && !ev.altKey ? 1 : 0);
      setDragTimeHud({ label: `${mk.label} @ ${nextT.toFixed(2)}s`, x: ev.clientX, y: ev.clientY });
      const curShow = showRef.current;
      onChangeShow({
        ...curShow,
        markers: (curShow.markers ?? [])
          .map((m) => (m.id === mk.id ? { ...m, timeSec: nextT } : m))
          .sort((a, b) => a.timeSec - b.timeSec),
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragTimeHud(null);
      if (!moved) {
        setSelectedMarkerId((prev) => (prev === mk.id ? null : mk.id));
        onSeek(mk.timeSec);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startLoopBraceGesture = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'start' | 'end' | 'move'
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();
    const initialSnapshot = showRef.current;
    const areaEl = tracksAreaRef.current;
    if (!areaEl) return;
    const areaWidth = Math.max(120, areaEl.getBoundingClientRect().width);
    const startX = e.clientX;
    const curDur = Math.max(8, initialSnapshot.durationSec);
    const orig = clampLoopBrace(
      initialSnapshot.loopStartSec ?? 0,
      initialSnapshot.loopEndSec ?? curDur,
      curDur,
      0.5
    );
    undoStackRef.current = [...undoStackRef.current.slice(-29), initialSnapshot];
    redoStackRef.current = [];
    setUndoCount(undoStackRef.current.length);
    setRedoCount(0);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dt = (dx / areaWidth) * curDur;
      let rawStart = orig.startSec;
      let rawEnd = orig.endSec;
      if (mode === 'start') {
        rawStart = snapSec(orig.startSec + dt, ev.altKey);
      } else if (mode === 'end') {
        rawEnd = snapSec(orig.endSec + dt, ev.altKey);
      } else {
        const span = orig.endSec - orig.startSec;
        rawStart = Math.max(0, Math.min(curDur - span, snapSec(orig.startSec + dt, ev.altKey)));
        rawEnd = rawStart + span;
      }
      const nextBounds = clampLoopBrace(rawStart, rawEnd, curDur, 0.5);
      setDragTimeHud({
        label: `LOOP ${nextBounds.startSec.toFixed(1)}s – ${nextBounds.endSec.toFixed(1)}s`,
        x: ev.clientX,
        y: ev.clientY,
      });
      const curShow = showRef.current;
      onChangeShow({
        ...curShow,
        loopStartSec: nextBounds.startSec,
        loopEndSec: nextBounds.endSec,
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragTimeHud(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const clientXToTime = (clientX: number, snapBeatDiv = 0): number => {
    const el = tracksAreaRef.current;
    if (!el) return playheadSec;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const raw = frac * duration;
    if (snapBeatDiv > 0) {
      return snapSec(raw, false);
    }
    return Math.max(0, Math.min(duration, Math.round(raw * 20) / 20));
  };

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    onSeek(clientXToTime(e.clientX, 1));
  };

  const startRulerScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onSeek(clientXToTime(e.clientX, e.altKey ? 0 : 1));
    const onMove = (ev: PointerEvent) => {
      onSeek(clientXToTime(ev.clientX, ev.altKey ? 0 : 1));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startClipGesture = (
    e: React.PointerEvent<HTMLElement>,
    cue: TimelineCue,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const initialSnapshot = showRef.current;
    const isLocked = isCueLockedInShow(initialSnapshot, cue);
    const areaEl = tracksAreaRef.current;
    if (!areaEl) return;
    const areaWidth = Math.max(120, areaEl.getBoundingClientRect().width);
    const startX = e.clientX;
    const startY = e.clientY;
    const origStart = cue.timeSec;
    const origDur = clampCueDurationSec(cue.durationSec ?? 2.5);
    const origEnd = origStart + origDur;
    const activeScope = editScopeRef.current;
    const isMultiSelected =
      selectedCueIdsRef.current.length > 1 && selectedCueIdsRef.current.includes(cue.id);
    const scopeTargetIds =
      activeScope !== 'single'
        ? resolveCueTargetIdsForScope({
            activeCueId: cue.id,
            selectedCueIds: selectedCueIdsRef.current,
            show: initialSnapshot,
            stageTracks: stageTracksRef.current,
            scope: activeScope,
          })
        : isMultiSelected
        ? selectedCueIdsRef.current
        : [cue.id];
    const isBatchMove = mode === 'move' && scopeTargetIds.length > 1;
    const isBatchTrim =
      (mode === 'trim-left' || mode === 'trim-right') && scopeTargetIds.length > 1;
    const batchMoveIdSet = new Set(scopeTargetIds.length > 0 ? scopeTargetIds : [cue.id]);
    const origStartsById = new Map<string, { start: number; dur: number }>();
    for (const c of initialSnapshot.cues) {
      if (batchMoveIdSet.has(c.id) && !isCueLockedInShow(initialSnapshot, c)) {
        origStartsById.set(c.id, {
          start: c.timeSec,
          dur: clampCueDurationSec(c.durationSec ?? 2.5),
        });
      }
    }
    let moved = false;
    let triggeredHoldModal = false;

    const anchorEl = e.currentTarget as HTMLElement;
    const holdTimer =
      mode === 'move'
        ? window.setTimeout(() => {
            if (moved) return;
            triggeredHoldModal = true;
            suppressNextClickRef.current = true;
            didDragClipRef.current = true;
            cleanupListeners();
            try {
              navigator?.vibrate?.(12);
            } catch {
              // ignore unsupported vibration API
            }
            const r = anchorEl.getBoundingClientRect();
            setSelectedCueIds([cue.id]);
            setLongPressMenu({
              cueId: cue.id,
              rect: { left: r.left, top: r.top, width: r.width, height: r.height },
            });
          }, LONG_PRESS_DURATION_MS)
        : null;

    const clearHoldTimer = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (triggeredHoldModal) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) < LONG_PRESS_MOVE_TOLERANCE_PX && Math.abs(dy) < LONG_PRESS_MOVE_TOLERANCE_PX) return;
      if (isLocked) {
        clearHoldTimer();
        return;
      }
      if (!moved) {
        moved = true;
        clearHoldTimer();
        didDragClipRef.current = true;
        undoStackRef.current = [...undoStackRef.current.slice(-29), initialSnapshot];
        redoStackRef.current = [];
        setUndoCount(undoStackRef.current.length);
        setRedoCount(0);
      }
      const curShow = showRef.current;
      const curDur = Math.max(8, curShow.durationSec);
      const deltaSec = (dx / areaWidth) * curDur;
      let nextStart = origStart;
      let nextDur = origDur;

      if (mode === 'move') {
        const rawStart = origStart + deltaSec;
        const snapped = snapSec(rawStart, ev.altKey, batchMoveIdSet);
        nextStart = Math.max(0, Math.min(Math.max(0, curDur - origDur), snapped));

        if (isBatchMove && origStartsById.size > 1) {
          let effectiveDelta = nextStart - origStart;
          let minAllowedDelta = -Infinity;
          let maxAllowedDelta = Infinity;
          for (const info of origStartsById.values()) {
            minAllowedDelta = Math.max(minAllowedDelta, -info.start);
            maxAllowedDelta = Math.min(maxAllowedDelta, Math.max(0, curDur - info.dur) - info.start);
          }
          effectiveDelta = Math.max(minAllowedDelta, Math.min(maxAllowedDelta, effectiveDelta));
          setDragTimeHud({
            label: `${origStartsById.size} clips ${effectiveDelta >= 0 ? '+' : ''}${effectiveDelta.toFixed(2)}s`,
            x: ev.clientX,
            y: ev.clientY,
          });
          onChangeShow({
            ...curShow,
            cues: sortTimelineCues(
              curShow.cues.map((c) => {
                const info = origStartsById.get(c.id);
                if (!info) return c;
                return {
                  ...c,
                  timeSec: Math.round((info.start + effectiveDelta) * 100) / 100,
                };
              })
            ),
          });
          return;
        }
        // Hit-test track lanes vertically for Ableton-style cross-track drag & drop
        let hoveredTrack: StageTimecodeTrack | null = null;
        for (const tr of displayTracks) {
          const laneEl = laneRefsMap.current.get(tr.key);
          if (!laneEl) continue;
          const r = laneEl.getBoundingClientRect();
          if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
            if (!isTrackRowLockedInShow(curShow, tr.key, tr.trackId)) {
              hoveredTrack = tr;
            }
            break;
          }
        }
        const origKey = cue.targetBlockId ?? `zone:${cue.track}`;
        const nextTrackChanged = hoveredTrack && hoveredTrack.key !== origKey;
        setHoverMoveTrackKey(hoveredTrack ? hoveredTrack.key : null);
        setDragTimeHud({
          label: nextTrackChanged
            ? `@ ${nextStart.toFixed(2)}s · ${hoveredTrack!.label}`
            : `@ ${nextStart.toFixed(2)}s`,
          x: ev.clientX,
          y: ev.clientY,
        });
        onChangeShow({
          ...curShow,
          cues: sortTimelineCues(
            curShow.cues.map((c) => {
              if (c.id !== cue.id) return c;
              if (hoveredTrack && hoveredTrack.key !== (c.targetBlockId ?? `zone:${c.track}`)) {
                const sanitizedFx = sanitizePieceFxForCategory(c.pieceFx, hoveredTrack.fxCategory);
                const seededPieceFx =
                  hoveredTrack.blockId && hoveredTrack.fxCategory === 'laser' && !sanitizedFx?.laserPattern && c.action === 'laser_pattern' && c.value
                    ? {
                        enabled: true,
                        ...(sanitizedFx ?? {}),
                        laserPattern: c.value as LaserPattern,
                      }
                    : sanitizedFx;
                return {
                  ...c,
                  timeSec: Math.round(nextStart * 100) / 100,
                  durationSec: nextDur,
                  track: hoveredTrack.trackId,
                  targetBlockId: hoveredTrack.blockId ?? undefined,
                  color: hoveredTrack.accent,
                  pieceFx: seededPieceFx,
                };
              }
              return { ...c, timeSec: Math.round(nextStart * 100) / 100, durationSec: nextDur };
            })
          ),
        });
        return;
      } else if (mode === 'trim-left') {
        const rawStart = origStart + deltaSec;
        const rawDur = origEnd - rawStart;
        const snapped =
          rawDur >= 0.45
            ? snapSec(rawStart, ev.altKey, new Set([cue.id]))
            : Math.round(rawStart * 10) / 10;
        nextStart = Math.max(0, Math.min(origEnd - MIN_CUE_DURATION_SEC, snapped));
        nextDur = clampCueDurationSec(origEnd - nextStart);
        setDragTimeHud({
          label: `${nextStart.toFixed(2)}s · ${formatCueDurationCompact(nextDur)}`,
          x: ev.clientX,
          y: ev.clientY,
        });
      } else {
        const rawDur = origDur + deltaSec;
        const snappedEnd =
          rawDur >= 0.45
            ? snapSec(origStart + rawDur, ev.altKey, new Set([cue.id]))
            : Math.round((origStart + rawDur) * 10) / 10;
        nextDur = clampCueDurationSec(Math.min(curDur - origStart, snappedEnd - origStart));
        setDragTimeHud({
          label: `Dur ${formatCueDurationCompact(nextDur)}`,
          x: ev.clientX,
          y: ev.clientY,
        });
      }

      if (isBatchTrim && origStartsById.size > 1) {
        if (mode === 'trim-left') {
          const appliedDelta = nextStart - origStart;
          setDragTimeHud({
            label: `${origStartsById.size} clips · Start ${appliedDelta >= 0 ? '+' : ''}${appliedDelta.toFixed(2)}s`,
            x: ev.clientX,
            y: ev.clientY,
          });
          onChangeShow({
            ...curShow,
            cues: sortTimelineCues(
              curShow.cues.map((c) => {
                const info = origStartsById.get(c.id);
                if (!info) return c;
                const origEndC = info.start + info.dur;
                const ns = Math.max(0, Math.min(origEndC - MIN_CUE_DURATION_SEC, Math.round((info.start + appliedDelta) * 100) / 100));
                const nd = clampCueDurationSec(origEndC - ns);
                return { ...c, timeSec: ns, durationSec: nd };
              })
            ),
          });
          return;
        }
        const appliedDurDelta = nextDur - origDur;
        setDragTimeHud({
          label: `${origStartsById.size} clips · Dur ${appliedDurDelta >= 0 ? '+' : ''}${appliedDurDelta.toFixed(2)}s`,
          x: ev.clientX,
          y: ev.clientY,
        });
        let nextShowDur = curShow.durationSec;
        const nextCuesTrim = curShow.cues.map((c) => {
          const info = origStartsById.get(c.id);
          if (!info) return c;
          const nd = clampCueDurationSec(info.dur + appliedDurDelta);
          nextShowDur = computeAutoExpandedShowDuration(nextShowDur, info.start, nd);
          return { ...c, durationSec: nd };
        });
        onChangeShow({
          ...curShow,
          durationSec: nextShowDur,
          cues: sortTimelineCues(nextCuesTrim),
        });
        return;
      }

      onChangeShow({
        ...curShow,
        cues: sortTimelineCues(
          curShow.cues.map((c) =>
            c.id === cue.id
              ? { ...c, timeSec: Math.round(nextStart * 100) / 100, durationSec: nextDur }
              : c
          )
        ),
      });
    };

    const cleanupListeners = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onUp = () => {
      clearHoldTimer();
      cleanupListeners();
      setDragTimeHud(null);
      setHoverMoveTrackKey(null);
      if (moved) {
        window.setTimeout(() => {
          didDragClipRef.current = false;
        }, 40);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleAddStageTrackClip = (stageTrack: StageTimecodeTrack, atTimeSec?: number) => {
    const t =
      atTimeSec !== undefined
        ? Math.max(0, Math.min(duration - 0.5, atTimeSec))
        : getSnappedPlayhead();
    const blk = stageTrack.blockId ? blocks.find((b) => b.id === stageTrack.blockId) : undefined;
    const clip = createClipForStageTrack(
      stageTrack,
      t,
      consoleState,
      ledUseMedia,
      language,
      blk?.fxConfig
    );
    const nextDur = computeAutoExpandedShowDuration(
      show.durationSec,
      clip.timeSec,
      clip.durationSec ?? 2.5
    );
    commitShow({
      ...show,
      durationSec: nextDur,
      cues: sortTimelineCues([...show.cues, clip]),
    });
    setSelectedCueId(clip.id);
    onSeek(t);
  };

  const executeAutoCuePlacedStage = () => {
    if (placedUnitTracks.length === 0) {
      commitShow(buildPresetFestivalIntroShow());
      onSeek(0);
      return;
    }
    const generated: TimelineCue[] = [];
    const laserPatterns: LaserPattern[] = ['sine_wave_sheet', 'single_beam', 'fan', 'tunnel'];
    const laserColors = ['#00f0ff', '#ff1e42', '#10ff70', '#a855f7'];
    let laserIdx = 0;
    placedUnitTracks.forEach((tr, idx) => {
      const start = Math.round(((idx * 1.5) % Math.max(4, duration - 6)) * 10) / 10;
      if (tr.fxCategory === 'laser') {
        const pat = laserPatterns[laserIdx % laserPatterns.length];
        const col = laserColors[laserIdx % laserColors.length];
        laserIdx += 1;
        generated.push(
          createClipForStageTrack(tr, start, consoleState, ledUseMedia, language, {
            enabled: true,
            laserPattern: pat,
            color: col,
            chop: laserIdx % 2 === 0,
            speedMul: 1.1,
            intensityMul: 1.0,
          })
        );
      } else {
        generated.push(
          createClipForStageTrack(tr, start, consoleState, ledUseMedia, language)
        );
      }
    });
    commitShow({
      ...show,
      cues: sortTimelineCues(generated),
    });
    if (generated[0]) setSelectedCueId(generated[0].id);
    onSeek(0);
  };

  const handleAutoCuePlacedStage = () => {
    if (show.cues.length > 0) {
      setConfirmAction('auto_cue');
      return;
    }
    executeAutoCuePlacedStage();
  };

  const canSplitSelected = Boolean(
    selectedCue && !selectedTrackLocked && splitTimelineCueAtPlayhead(selectedCue, playheadSec)
  );

  const handleSplitSelected = () => {
    if (!selectedCue || selectedTrackLocked) return;
    const split = splitTimelineCueAtPlayhead(selectedCue, playheadSec);
    if (!split) return;
    const [left, right] = split;
    const nextCues = sortTimelineCues([
      ...show.cues.filter((c) => c.id !== selectedCue.id),
      left,
      right,
    ]);
    commitShow({ ...show, cues: nextCues });
    setSelectedCueId(right.id);
  };

  const handleCycleZoom = (dir: 1 | -1) => {
    const idx = ZOOM_STEPS.findIndex((z) => z === timelineZoom);
    const cur = idx === -1 ? 0 : idx;
    const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, cur + dir));
    setTimelineZoom(ZOOM_STEPS[nextIdx]);
  };

  const handleCaptureFullConsole = () => {
    const t = getSnappedPlayhead();
    const id = `tc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const clip: TimelineCue = {
      id,
      timeSec: t,
      durationSec: 4.0,
      track: 'master',
      action: 'console_patch',
      label:
        language === 'ar'
          ? 'لقطة كونسول كاملة'
          : language === 'fr'
          ? 'Look Console Complet'
          : language === 'de'
          ? 'Kompletter Look'
          : 'Full Console Look',
      color: '#34d399',
      fadeSec: 1.5,
      ledUseMedia,
      consolePatch: {
        masterPower: consoleState.masterPower,
        masterDimmer: consoleState.masterDimmer,
        laserPattern: consoleState.laserPattern,
        laserColorPalette: consoleState.laserColorPalette,
        laserDualSplit: consoleState.laserDualSplit,
        lightColorPalette: consoleState.lightColorPalette,
        ledColorPalette: consoleState.ledColorPalette,
        goboPattern: consoleState.goboPattern,
        movementPreset: consoleState.movementPreset,
        beamSpread: consoleState.beamSpread,
        patternRotate: consoleState.patternRotate,
        movementSpeed: consoleState.movementSpeed,
        manualTiltHeight: consoleState.manualTiltHeight,
        hazeDensity: consoleState.hazeDensity,
        bloomStrength: consoleState.bloomStrength,
        beamZoom: consoleState.beamZoom,
        ledBrightness: consoleState.ledBrightness,
        moverPanOffset: consoleState.moverPanOffset,
        moverTiltOffset: consoleState.moverTiltOffset,
        prismGobo: consoleState.prismGobo,
        chopShutter: consoleState.chopShutter,
        beamTwist: consoleState.beamTwist,
        verticalSweep: consoleState.verticalSweep,
        horizontalPanScan: consoleState.horizontalPanScan,
        wristbandMode: consoleState.wristbandMode,
        waterfallPyroActive: consoleState.waterfallPyroActive,
        arenaBalloonsActive: consoleState.arenaBalloonsActive,
        activeGroups: { ...consoleState.activeGroups },
        dmxGroups: { ...consoleState.dmxGroups },
      },
    };
    const nextDur = computeAutoExpandedShowDuration(
      show.durationSec,
      clip.timeSec,
      clip.durationSec ?? 4.0
    );
    commitShow({
      ...show,
      durationSec: nextDur,
      cues: sortTimelineCues([...show.cues, clip]),
    });
    setSelectedCueId(clip.id);
  };

  const getScopeTargetsForCue = (cueId: string, overrideScope?: TimelineEditScope): string[] =>
    resolveCueTargetIdsForScope({
      activeCueId: cueId,
      selectedCueIds: selectedCueIdsRef.current,
      show: showRef.current,
      stageTracks,
      scope: overrideScope ?? editScope,
    });

  const updateCue = (
    id: string,
    updater: (prev: TimelineCue) => TimelineCue,
    triggers?: TimelinePreviewTriggers,
    forceSingle = false
  ) => {
    const curShow = showRef.current;
    const target = curShow.cues.find((c) => c.id === id);
    if (!target || isCueLockedInShow(curShow, target)) return;
    const targetIds = forceSingle ? [id] : getScopeTargetsForCue(id);
    const { show: nextShow, updatedCues } = applyUniversalCuePatch(
      curShow,
      targetIds.length > 0 ? targetIds : [id],
      updater
    );
    if (updatedCues.length === 0) return;
    commitShow(nextShow);
    if (autoPreview && onPreviewPatch) {
      if (updatedCues.length > 1) {
        previewCuesOnStage(updatedCues);
      } else {
        const cueObj = updatedCues[0];
        const patch = resolveEffectiveConsolePatchForCue(cueObj);
        if (
          Object.keys(patch).length > 0 ||
          cueObj.ledUseMedia !== undefined ||
          (triggers && (triggers.triggerFireworks || triggers.triggerStreamers || triggers.triggerHeavyDrop))
        ) {
          onPreviewPatch(patch, cueObj.ledUseMedia, triggers);
        }
      }
    }
  };

  const patchSelectedCueConsole = (
    patch: Partial<ConsoleState>,
    extra?: Partial<
      Pick<
        TimelineCue,
        'label' | 'color' | 'ledUseMedia' | 'triggerFireworks' | 'triggerStreamers' | 'triggerHeavyDrop'
      >
    >
  ) => {
    if (!selectedCue || selectedTrackLocked) return;
    const triggers: TimelinePreviewTriggers | undefined =
      extra?.triggerFireworks === true ||
      extra?.triggerStreamers === true ||
      extra?.triggerHeavyDrop === true
        ? {
            triggerFireworks: extra?.triggerFireworks === true,
            triggerStreamers: extra?.triggerStreamers === true,
            triggerHeavyDrop: extra?.triggerHeavyDrop === true,
          }
        : undefined;
    updateCue(
      selectedCue.id,
      (prev) => {
        const basePatch = resolveEffectiveConsolePatchForCue(prev);
        const mergedPatch: Partial<ConsoleState> = {
          ...basePatch,
          ...patch,
        };
        if (patch.activeGroups || basePatch.activeGroups) {
          mergedPatch.activeGroups = {
            ...consoleState.activeGroups,
            ...(basePatch.activeGroups ?? {}),
            ...(patch.activeGroups ?? {}),
          };
        } else {
          delete mergedPatch.activeGroups;
        }
        if (patch.dmxGroups || basePatch.dmxGroups) {
          mergedPatch.dmxGroups = {
            ...consoleState.dmxGroups,
            ...(basePatch.dmxGroups ?? {}),
            ...(patch.dmxGroups ?? {}),
          };
        } else {
          delete mergedPatch.dmxGroups;
        }
        return {
          ...prev,
          action: 'console_patch',
          consolePatch: mergedPatch,
          ...(extra ?? {}),
        };
      },
      triggers
    );
  };

  const handleDuplicateSelected = () => {
    if (!selectedCue || selectedTrackLocked) return;
    const t = getSnappedPlayhead();
    const { show: nextShow, createdIds } = duplicateOrPasteTimelineCues(show, [selectedCue], t);
    if (createdIds.length === 0) return;
    commitShow(nextShow);
    setSelectedCueId(createdIds[0]);
  };

  const handleDeleteCue = (id: string) => {
    const target = show.cues.find((c) => c.id === id);
    if (!target || isCueLockedInShow(show, target)) return;
    commitShow({
      ...show,
      cues: show.cues.filter((c) => c.id !== id),
    });
    if (selectedCueId === id) {
      setSelectedCueId(null);
    }
  };

  const handleNudgeCue = (id: string, deltaSec: number) => {
    updateCue(id, (c) => ({
      ...c,
      timeSec: Math.max(0, Math.min(duration, Math.round((c.timeSec + deltaSec) * 100) / 100)),
    }));
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(show, null, 2)], { type: 'application/json' });
    triggerBlobDownload(
      blob,
      `${show.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'show'}.timecode.json`
    );
  };

  const handleExportCueSheetCsv = () => {
    const csv = buildCueSheetCsv(show);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `${show.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'show'}-cue-sheet.csv`
    );
  };

  const handleBakePhaser = () => {
    const preferred = stageTracks.filter(
      (tr) => tr.fxCategory === 'laser' || tr.fxCategory === 'light'
    );
    const targets = preferred.length > 0 ? preferred : stageTracks;
    if (targets.length === 0) return;
    const baked = bakePhaserToTimelineCues(phaserCfg, targets, playheadSec, show.bpm);
    if (baked.length === 0) return;
    let nextDuration = show.durationSec;
    for (const c of baked) {
      nextDuration = computeAutoExpandedShowDuration(nextDuration, c.timeSec, c.durationSec ?? 2.5);
    }
    commitShow({
      ...show,
      durationSec: nextDuration,
      cues: sortTimelineCues([...show.cues, ...baked]),
    });
    setSelectedCueIds(baked.map((c) => c.id));
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseTimecodeShowJson(text);
      if (!parsed) {
        setImportError(language === 'ar' ? 'ملف التايملاين غير صالح' : 'Invalid timecode JSON file.');
        return;
      }
      setImportError(null);
      commitShow(parsed);
      onSeek(0);
    } catch {
      setImportError(language === 'ar' ? 'تعذّر قراءة الملف' : 'Could not read file.');
    }
  };

  const isLaserCueEntry = (c: TimelineCue): boolean => {
    if (c.targetBlockId) {
      return stageTrackByBlockId.get(c.targetBlockId)?.fxCategory === 'laser';
    }
    return c.track === 'lasers';
  };

  const applyLaserFxPatchWithScope = (
    patch: Partial<PieceFxConfig>,
    extra?: Partial<Pick<TimelineCue, 'label' | 'color'>>
  ) => {
    if (!selectedCue) return;
    updateSelectedPieceFx(patch, extra);
  };

  const updateSelectedPieceFx = (
    patch: Partial<PieceFxConfig>,
    extra?: Partial<Pick<TimelineCue, 'label' | 'color' | 'ledUseMedia' | 'triggerFireworks' | 'triggerStreamers'>>
  ) => {
    if (!selectedCue || selectedTrackLocked) return;
    updateCue(selectedCue.id, (prev) => {
      if (prev.targetBlockId) {
        return {
          ...prev,
          action: 'console_patch',
          pieceFx: {
            enabled: true,
            ...(prev.pieceFx ?? {}),
            ...patch,
          },
          ...(extra ?? {}),
        };
      }
      const nextConsole: Partial<ConsoleState> = {
        ...resolveEffectiveConsolePatchForCue(prev),
        ...(patch.enabled !== undefined ? { masterPower: patch.enabled } : {}),
        ...(patch.laserPattern && patch.laserPattern !== 'inherit' && patch.laserPattern !== 'blackout'
          ? { laserPattern: patch.laserPattern }
          : {}),
        ...(patch.chop !== undefined ? { chopShutter: patch.chop } : {}),
      };
      return {
        ...prev,
        action: 'console_patch',
        consolePatch: nextConsole,
        ...(extra ?? {}),
      };
    });
  };

  // --- MULTI-SELECT & BATCH OPERATIONS ---
  const selectedCueIdSet = useMemo(() => new Set(selectedCueIds), [selectedCueIds]);
  const selectedCuesList = useMemo(
    () => show.cues.filter((c) => selectedCueIdSet.has(c.id)),
    [show.cues, selectedCueIdSet]
  );

  const previewCuesOnStage = (cuesToPreview: readonly TimelineCue[]) => {
    if (!onPreviewPatch || cuesToPreview.length === 0) return;
    const blockFxOverrides: Record<string, PieceFxConfig> = {};
    let mergedConsole: Partial<ConsoleState> = { masterPower: true };
    let nextLedUseMedia: boolean | undefined;

    for (const c of cuesToPreview) {
      if (c.targetBlockId) {
        const pieceCfg: PieceFxConfig = {
          enabled: true,
          ...(c.pieceFx ?? {}),
        };
        if (
          pieceCfg.laserPattern === 'blackout' ||
          pieceCfg.lightMode === 'off' ||
          pieceCfg.pyroMode === 'off'
        ) {
          pieceCfg.enabled = false;
        } else if (
          c.track === 'fx' &&
          !c.triggerFireworks &&
          !c.triggerStreamers &&
          (!pieceCfg.pyroMode || pieceCfg.pyroMode === 'inherit')
        ) {
          pieceCfg.pyroMode = 'active';
        }
        blockFxOverrides[c.targetBlockId] = pieceCfg;
      } else {
        mergedConsole = { ...mergedConsole, ...resolveEffectiveConsolePatchForCue(c) };
      }
      if (c.ledUseMedia !== undefined) nextLedUseMedia = c.ledUseMedia;
    }

    if (Object.keys(blockFxOverrides).length > 0) {
      mergedConsole.blockFxOverrides = blockFxOverrides;
    }
    onPreviewPatch(mergedConsole, nextLedUseMedia);
  };

  const handleToggleSelectCue = (cueId: string, additive = false) => {
    if (additive) {
      setSelectedCueIds((prev) =>
        prev.includes(cueId) ? prev.filter((id) => id !== cueId) : [...prev, cueId]
      );
    } else {
      setSelectedCueIds([cueId]);
    }
  };

  const handleSelectScope = (scope: CueSelectionScope) => {
    const ids = filterCueIdsByScope(show, stageTracks, scope);
    setSelectedCueIds(ids);
  };

  const handleAddSectionClip = (section: FixtureSectionGroup) => {
    const unlockedTracks = section.tracks.filter(
      (tr) => !isTrackRowLockedInShow(show, tr.key, tr.trackId)
    );
    if (unlockedTracks.length === 0) return;
    const t = getSnappedPlayhead();
    const { show: nextShow, createdIds } = createBatchClipsForTracks(
      show,
      unlockedTracks,
      t,
      3.0,
      consoleState,
      ledUseMedia,
      language
    );
    const expandedDur = computeAutoExpandedShowDuration(nextShow.durationSec, t, 3.0);
    commitShow({ ...nextShow, durationSec: expandedDur });
    if (createdIds.length > 0) {
      setSelectedCueIds(createdIds);
      setEditScope('same_type');
      setInspectorOpen(true);
    }
  };

  const handleSelectSection = (section: FixtureSectionGroup) => {
    const blockIdSet = new Set(section.blockIds);
    const sectionCueIds = show.cues
      .filter((c) => Boolean(c.targetBlockId && blockIdSet.has(c.targetBlockId)))
      .map((c) => c.id);
    if (sectionCueIds.length === 0) {
      handleAddSectionClip(section);
      return;
    }
    setSelectedCueIds(sectionCueIds);
    setEditScope('same_type');
    setInspectorOpen(true);
  };

  const handleSelectTrackRowCues = (st: StageTimecodeTrack) => {
    const rowCueIds = show.cues
      .filter((c) =>
        st.blockId ? c.targetBlockId === st.blockId : !c.targetBlockId && c.track === st.trackId
      )
      .map((c) => c.id);
    if (rowCueIds.length === 0) return;
    if (multiSelectMode) {
      const allIn = rowCueIds.every((id) => selectedCueIdSet.has(id));
      setSelectedCueIds((prev) => {
        if (allIn) {
          const rm = new Set(rowCueIds);
          return prev.filter((id) => !rm.has(id));
        }
        return Array.from(new Set([...prev, ...rowCueIds]));
      });
    } else {
      setSelectedCueIds(rowCueIds);
    }
  };

  const handleBatchAddTracks = (categoryFilter: 'all' | 'laser' | 'light' | 'pyro' | 'led') => {
    const targets =
      categoryFilter === 'all'
        ? placedUnitTracks
        : placedUnitTracks.filter((tr) => tr.fxCategory === categoryFilter);
    if (targets.length === 0) return;
    const t = getSnappedPlayhead();
    const { show: nextShow, createdIds } = createBatchClipsForTracks(
      show,
      targets,
      t,
      3.0,
      consoleState,
      ledUseMedia,
      language
    );
    if (createdIds.length === 0) return;
    commitShow(nextShow);
    setSelectedCueIds(createdIds);
    if (autoPreview) {
      const created = nextShow.cues.filter((c) => createdIds.includes(c.id));
      previewCuesOnStage(created);
    }
  };

  const handleBatchPatchSelected = (
    updater: (cue: TimelineCue, idx: number) => TimelineCue,
    triggerPreview = true
  ) => {
    if (selectedCueIds.length === 0) return;
    const nextShow = batchPatchTimelineCues(show, selectedCueIds, updater);
    commitShow(nextShow);
    if (triggerPreview && autoPreview) {
      const updated = nextShow.cues.filter((c) => selectedCueIdSet.has(c.id));
      previewCuesOnStage(updated);
    }
  };

  const handleBatchPatchPieceFx = (
    patch: Partial<PieceFxConfig>,
    extra?: Partial<Pick<TimelineCue, 'label' | 'color' | 'ledUseMedia'>>,
    categoryOnly?: StageTimecodeTrack['fxCategory']
  ) => {
    handleBatchPatchSelected((cue) => {
      const unitCat = cue.targetBlockId
        ? stageTrackByBlockId.get(cue.targetBlockId)?.fxCategory
        : cue.track === 'lasers'
        ? 'laser'
        : cue.track === 'lighting'
        ? 'light'
        : cue.track === 'fx'
        ? 'pyro'
        : cue.track === 'led'
        ? 'led'
        : undefined;
      if (categoryOnly && unitCat !== categoryOnly) return cue;
      if (cue.targetBlockId) {
        return {
          ...cue,
          action: 'console_patch',
          pieceFx: {
            enabled: true,
            ...(cue.pieceFx ?? {}),
            ...patch,
          },
          ...(extra ?? {}),
        };
      }
      // Also update non-block channel cues cleanly when matching category
      const consoleUpdates: Partial<ConsoleState> = {};
      if (patch.enabled === false) {
        consoleUpdates.masterPower = false;
      } else {
        consoleUpdates.masterPower = true;
      }
      if (patch.laserPattern && patch.laserPattern !== 'inherit' && patch.laserPattern !== 'blackout') {
        consoleUpdates.laserPattern = patch.laserPattern;
      }
      if (patch.lightMode === 'strobe') consoleUpdates.manualStrobeHold = true;
      if (patch.lightMode === 'blinder') consoleUpdates.manualBlinderHold = true;
      if (patch.chop !== undefined) consoleUpdates.chopShutter = patch.chop;
      return {
        ...cue,
        action: 'console_patch',
        consolePatch: {
          ...resolveEffectiveConsolePatchForCue(cue),
          ...consoleUpdates,
        },
        ...(extra ?? {}),
      };
    });
  };

  const handleBatchAlignStartsToPlayhead = () => {
    const t = getSnappedPlayhead();
    handleBatchPatchSelected((cue) => ({ ...cue, timeSec: t }), false);
  };

  const handleBatchShiftStarts = (deltaSec: number) => {
    handleBatchPatchSelected(
      (cue) => ({
        ...cue,
        timeSec: Math.max(0, Math.round((cue.timeSec + deltaSec) * 100) / 100),
      }),
      false
    );
  };

  const handleBatchSetDuration = (sec: number) => {
    const clamped = clampCueDurationSec(sec);
    handleBatchPatchSelected((cue) => ({ ...cue, durationSec: clamped }), false);
  };

  const handleBatchSetFade = (fadeSec: number) => {
    handleBatchPatchSelected((cue) => ({ ...cue, fadeSec }), false);
  };

  const handleBatchSetFadeOut = (fadeOutSec: number) => {
    handleBatchPatchSelected((cue) => ({ ...cue, fadeOutSec }), false);
  };

  const handleBatchChaseStagger = (stepSec: number) => {
    if (selectedCuesList.length <= 1) return;
    const anchor = getSnappedPlayhead();
    const nextShow = generateChaseStaggerStarts(
      show,
      selectedCueIds,
      anchor,
      stepSec,
      chaseReverse,
      stageTracks
    );
    commitShow(nextShow);
  };

  const handleBatchDuplicateSelected = () => {
    if (selectedCuesList.length === 0) return;
    const { show: nextShow, createdIds } = duplicateOrPasteTimelineCues(
      show,
      selectedCuesList,
      getSnappedPlayhead()
    );
    if (createdIds.length === 0) return;
    commitShow(nextShow);
    setSelectedCueIds(createdIds);
  };

  const handleBatchCopySelected = () => {
    if (selectedCuesList.length === 0) return;
    setClipboardCues(selectedCuesList);
  };

  const handlePasteClipboard = () => {
    if (clipboardCues.length === 0) return;
    const { show: nextShow, createdIds } = duplicateOrPasteTimelineCues(
      show,
      clipboardCues,
      getSnappedPlayhead()
    );
    if (createdIds.length === 0) return;
    commitShow(nextShow);
    setSelectedCueIds(createdIds);
  };

  const handleBatchDeleteSelected = () => {
    if (selectedCuesList.length === 0) return;
    const deletable = selectedCuesList.filter((c) => !isCueLockedInShow(show, c));
    if (deletable.length === 0) return;
    const delSet = new Set(deletable.map((c) => c.id));
    commitShow({
      ...show,
      cues: show.cues.filter((c) => !delSet.has(c.id)),
    });
    setSelectedCueIds((prev) => prev.filter((id) => !delSet.has(id)));
  };

  const renderUniversalScopeBar = (cue: TimelineCue) => {
    const unitTrack = cue.targetBlockId ? stageTrackByBlockId.get(cue.targetBlockId) : undefined;
    const sameTypeIds = resolveCueTargetIdsForScope({
      activeCueId: cue.id,
      selectedCueIds,
      show,
      stageTracks,
      scope: 'same_type',
    });
    const sameCatIds = resolveCueTargetIdsForScope({
      activeCueId: cue.id,
      selectedCueIds,
      show,
      stageTracks,
      scope: 'same_category',
    });
    const allIds = resolveCueTargetIdsForScope({
      activeCueId: cue.id,
      selectedCueIds,
      show,
      stageTracks,
      scope: 'all',
    });
    if (allIds.length <= 1) return null;
    const typeLabel = unitTrack ? getBaseLabelForTrack(unitTrack) : cue.track;
    const catLabel =
      unitTrack?.fxCategory === 'laser' || cue.track === 'lasers'
        ? language === 'ar' ? 'ليزر' : 'Lasers'
        : unitTrack?.fxCategory === 'light' || cue.track === 'lighting'
        ? language === 'ar' ? 'إضاءة' : 'Lights'
        : unitTrack?.fxCategory === 'pyro' || cue.track === 'fx'
        ? language === 'ar' ? 'مؤثرات' : 'FX'
        : unitTrack?.fxCategory === 'led' || cue.track === 'led'
        ? 'LED'
        : unitTrack?.fxCategory === 'crowd' || cue.track === 'crowd'
        ? language === 'ar' ? 'جمهور' : 'Crowd'
        : cue.track;
    const activeTargetCount = getScopeTargetsForCue(cue.id).length;

    return (
      <div
        data-testid="tc-universal-scope-bar"
        className="p-1.5 rounded-lg bg-[#090d16] border border-cyan-500/35 space-y-1"
      >
        <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase tracking-wider">
          <span className="text-cyan-300">
            {language === 'ar' ? 'نطاق التعديل المتزامن' : 'Linked Edit Scope'}
          </span>
          <span
            data-testid="tc-scope-active-count"
            className={`px-1.5 py-0.5 rounded font-mono-tabular ${
              activeTargetCount > 1
                ? 'bg-violet-500/30 text-violet-200 border border-violet-400/50'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {activeTargetCount}×
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            data-testid="tc-scope-single"
            onClick={() => setEditScope('single')}
            aria-pressed={editScope === 'single'}
            className={`px-2 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border ${
              editScope === 'single'
                ? 'bg-slate-700 border-slate-500 text-white'
                : 'bg-[#121722] border-[#252c3b] text-slate-400 hover:text-white'
            }`}
          >
            {language === 'ar' ? 'هذا (1)' : 'This (1)'}
          </button>
          {selectedCueIds.length > 1 && (
            <button
              type="button"
              data-testid="tc-scope-selected"
              onClick={() => setEditScope('selected')}
              aria-pressed={editScope === 'selected'}
              className={`px-2 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border ${
                editScope === 'selected'
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-[#121722] border-sky-500/35 text-sky-300 hover:bg-sky-950/60'
              }`}
            >
              {language === 'ar' ? `المحدد (${selectedCueIds.length})` : `Sel (${selectedCueIds.length})`}
            </button>
          )}
          {sameTypeIds.length > 1 && (
            <button
              type="button"
              data-testid="tc-scope-same-type"
              onClick={() => setEditScope('same_type')}
              aria-pressed={editScope === 'same_type'}
              className={`px-2 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border truncate max-w-[160px] ${
                editScope === 'same_type'
                  ? 'bg-amber-500 border-amber-300 text-slate-950'
                  : 'bg-[#121722] border-amber-500/40 text-amber-300 hover:bg-amber-950/50'
              }`}
            >
              {language === 'ar' ? `كل ${typeLabel} (${sameTypeIds.length})` : `All ${typeLabel} (${sameTypeIds.length})`}
            </button>
          )}
          {sameCatIds.length > 1 && sameCatIds.length !== sameTypeIds.length && (
            <button
              type="button"
              data-testid="tc-scope-same-category"
              onClick={() => setEditScope('same_category')}
              aria-pressed={editScope === 'same_category'}
              className={`px-2 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border ${
                editScope === 'same_category'
                  ? 'bg-violet-600 border-violet-400 text-white'
                  : 'bg-[#121722] border-violet-500/35 text-violet-300 hover:bg-violet-950/50'
              }`}
            >
              {language === 'ar' ? `كل ${catLabel} (${sameCatIds.length})` : `All ${catLabel} (${sameCatIds.length})`}
            </button>
          )}
          <button
            type="button"
            data-testid="tc-scope-all"
            onClick={() => setEditScope('all')}
            aria-pressed={editScope === 'all'}
            className={`px-2 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border ${
              editScope === 'all'
                ? 'bg-emerald-500 border-emerald-300 text-slate-950'
                : 'bg-[#121722] border-emerald-500/35 text-emerald-300 hover:bg-emerald-950/50'
            }`}
          >
            {language === 'ar' ? `الكل (${allIds.length})` : `All (${allIds.length})`}
          </button>
        </div>
      </div>
    );
  };

  const renderUnitInspectorControls = (cue: TimelineCue, unitTrack: StageTimecodeTrack | undefined) => {
    const fx: PieceFxConfig = {
      enabled: true,
      ...(cue.pieceFx ?? {}),
    };
    const isEnabled = fx.enabled !== false && fx.laserPattern !== 'blackout' && fx.lightMode !== 'off' && fx.pyroMode !== 'off';
    const cueDur = clampCueDurationSec(cue.durationSec ?? 3.0);
    const cat = unitTrack?.fxCategory ?? (cue.track === 'lasers' ? 'laser' : cue.track === 'lighting' ? 'light' : cue.track === 'led' ? 'led' : 'pyro');
    const activeScopeTargetCount = getScopeTargetsForCue(cue.id).length;

    return (
      <div data-testid="timecode-unit-inspector" className="flex flex-col gap-2.5 text-[11px] text-slate-100">
        {renderUniversalScopeBar(cue)}
        {/* Unit Header + Auto-OFF Window */}
        <div className="p-2.5 rounded-lg bg-[#111827] border border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-5 h-5 rounded flex items-center justify-center shrink-0 text-white shadow-xs"
                style={{ backgroundColor: cue.color }}
              >
                <TrackIcon trackId={cue.track} className="w-3 h-3" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-display font-bold text-slate-100 truncate">
                  {unitTrack?.label ?? cue.label}
                </div>
                <div className="text-[9.5px] font-mono-tabular text-emerald-400 font-semibold">
                  {cue.timeSec.toFixed(1)}s → {(cue.timeSec + cueDur).toFixed(1)}s · Auto-OFF {formatCueDurationCompact(cueDur)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="timecode-unit-power-toggle"
                onClick={() =>
                  updateSelectedPieceFx({
                    enabled: !isEnabled,
                    ...(cat === 'laser' && isEnabled ? {} : {}),
                  })
                }
                className={`h-7 px-2 rounded border text-[10px] font-bold cursor-pointer ${
                  isEnabled
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                }`}
              >
                {isEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={handleDuplicateSelected}
                title={ui.duplicateBtn}
                className="h-7 w-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCue(cue.id)}
                title={ui.deleteBtn}
                className="h-7 w-7 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Target Fixture / Track Selector (switch Flame Cannon #1 vs #2 etc.) */}
          {displayTracks.length > 1 && (
            <label className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#0b101b] border border-slate-800">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                {language === 'ar' ? 'الجهاز المستهدف' : 'Target Unit'}
              </span>
              <select
                data-testid="tc-inspector-target-track"
                value={cue.targetBlockId ?? `zone:${cue.track}`}
                onChange={(e) => {
                  const chosen = displayTracks.find((tr) => tr.key === e.target.value);
                  if (!chosen) return;
                  updateCue(cue.id, (prev) => ({
                    ...prev,
                    track: chosen.trackId,
                    targetBlockId: chosen.blockId ?? undefined,
                    color: chosen.accent,
                    pieceFx: sanitizePieceFxForCategory(prev.pieceFx, chosen.fxCategory),
                  }));
                }}
                className="min-w-0 max-w-[170px] bg-[#141a28] border border-[#2a3347] rounded px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200 outline-none focus:border-cyan-400 cursor-pointer"
              >
                {displayTracks.map((tr) => (
                  <option key={tr.key} value={tr.key}>
                    {tr.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Timing: Start, Duration (0.1s min + Min/Sec dialog) */}
          <div className="grid grid-cols-2 gap-2" dir="ltr">
            <div className="p-1.5 rounded bg-[#0b101b] border border-slate-800 flex flex-col gap-1">
              <div className="flex justify-between text-[9.5px] text-slate-400 font-semibold">
                <span>{ui.startTime}</span>
                <span className="font-mono-tabular text-cyan-400 font-bold">{cue.timeSec.toFixed(1)}s</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleNudgeCue(cue.id, -0.5)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer"
                >
                  -0.5
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, duration - MIN_CUE_DURATION_SEC)}
                  step={0.1}
                  value={cue.timeSec}
                  onChange={(e) =>
                    updateCue(cue.id, (prev) => ({
                      ...prev,
                      timeSec: Math.max(0, Math.min(duration - MIN_CUE_DURATION_SEC, Number(e.target.value))),
                    }))
                  }
                  className="flex-1 h-1.5 accent-cyan-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => handleNudgeCue(cue.id, +0.5)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer"
                >
                  +0.5
                </button>
              </div>
            </div>

            <div className="p-1.5 rounded bg-[#0b101b] border border-slate-800 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1 text-[9.5px] text-slate-400 font-semibold">
                <span className="truncate">{ui.clipDur} (Auto-OFF)</span>
                <button
                  type="button"
                  data-testid="timecode-open-duration-modal"
                  onClick={() => openDurationModalForCue(cue)}
                  title="Set exact duration (Minutes & Seconds) — or hold clip"
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 font-mono-tabular text-amber-300 font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Clock className="w-2.5 h-2.5" />
                  <span data-testid="timecode-clip-duration-val">{formatCueDurationCompact(cueDur)}</span>
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="timecode-dur-minus-01"
                  onClick={() => applyClipDurationSec(cue.id, cueDur - 0.1)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer"
                >
                  -0.1
                </button>
                <input
                  type="range"
                  aria-label="Clip Duration"
                  min={MIN_CUE_DURATION_SEC}
                  max={Math.min(60, duration)}
                  step={0.1}
                  value={Math.min(60, cueDur)}
                  onChange={(e) => applyClipDurationSec(cue.id, Number(e.target.value))}
                  className="flex-1 h-1.5 accent-amber-400 cursor-pointer"
                />
                <button
                  type="button"
                  data-testid="timecode-dur-plus-01"
                  onClick={() => applyClipDurationSec(cue.id, cueDur + 0.1)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer"
                >
                  +0.1
                </button>
              </div>
            </div>
          </div>

          {/* Clip Rename & Fade In / Out */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1" dir="ltr">
            <label className="flex flex-col gap-0.5 text-[9px] font-semibold text-slate-400">
              <span>{ui.colName}</span>
              <input
                type="text"
                maxLength={32}
                value={cue.label}
                onChange={(e) =>
                  updateCue(cue.id, (prev) => ({ ...prev, label: e.target.value.slice(0, 32) }))
                }
                aria-label="Clip Label"
                className="h-6 px-1.5 rounded bg-[#0b101b] border border-slate-700 text-[10px] font-semibold text-slate-100 outline-none focus:border-cyan-400"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[9px] font-semibold text-slate-400">
              <div className="flex justify-between">
                <span>Fade In</span>
                <span className="font-mono-tabular text-cyan-300">{(cue.fadeSec ?? 0).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(10, cueDur)}
                step={0.1}
                value={Math.min(cue.fadeSec ?? 0, Math.min(10, cueDur))}
                onChange={(e) =>
                  updateCue(cue.id, (prev) => ({ ...prev, fadeSec: Math.round(Number(e.target.value) * 10) / 10 }))
                }
                className="h-1.5 mt-1.5 accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[9px] font-semibold text-slate-400">
              <div className="flex justify-between">
                <span>Fade Out</span>
                <span className="font-mono-tabular text-fuchsia-300">{(cue.fadeOutSec ?? 0).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.min(10, cueDur)}
                step={0.1}
                value={Math.min(cue.fadeOutSec ?? 0, Math.min(10, cueDur))}
                onChange={(e) =>
                  updateCue(cue.id, (prev) => ({ ...prev, fadeOutSec: Math.round(Number(e.target.value) * 10) / 10 }))
                }
                className="h-1.5 mt-1.5 accent-fuchsia-400 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Unit-Specific Capabilities */}
        {cat === 'laser' && (() => {
          const currentPat = fx.laserPattern ?? 'sine_wave_sheet';
          const effectiveTargetCount = activeScopeTargetCount;
          return (
          <div className="p-2 rounded-lg bg-[#111827] text-slate-100 border border-slate-800 space-y-1.5">

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="text-[9.5px] font-display font-bold uppercase tracking-wider text-sky-400 whitespace-nowrap">
                    {language === 'ar' ? 'أشكال الليزر' : 'Laser Pattern'} ({ALL_LASER_PATTERNS.length})
                  </div>
                  {effectiveTargetCount > 1 && (
                    <span className="text-[9px] text-violet-300 font-semibold whitespace-nowrap">
                      · {effectiveTargetCount}×
                    </span>
                  )}
                </div>
                <span className="font-mono-tabular text-[9.5px] font-bold text-sky-200 bg-sky-950/80 border border-sky-500/40 px-1.5 py-0.5 rounded whitespace-nowrap">
                  {getLaserPatternCode(currentPat)} · {getLaserPatternLabel(currentPat, language)}
                </span>
              </div>
              <div className="grid grid-cols-9 gap-0.5">
                {ALL_LASER_PATTERNS.map((pat) => {
                  const active = currentPat === pat.id;
                  const patName = language === 'ar' ? pat.labelAr : pat.label;
                  return (
                    <button
                      key={pat.id}
                      type="button"
                      data-testid={`timecode-laser-pat-${pat.code.toLowerCase()}`}
                      aria-pressed={active}
                      aria-label={`${pat.code} ${patName}`}
                      title={`${pat.code} — ${patName}`}
                      onClick={() =>
                        applyLaserFxPatchWithScope(
                          { enabled: true, laserPattern: pat.id },
                          { label: `${pat.code} ${patName}` }
                        )
                      }
                      className={`h-5.5 rounded border font-mono-tabular text-[8.5px] font-extrabold cursor-pointer transition-colors flex items-center justify-center ${
                        active
                          ? 'bg-cyan-400 border-cyan-200 text-slate-950 shadow-xs'
                          : pat.essential
                          ? 'bg-cyan-950/60 border-cyan-700/70 text-cyan-200 hover:border-cyan-400'
                          : 'bg-[#171b24] border-[#293142] text-slate-300 hover:border-cyan-400'
                      }`}
                    >
                      {pat.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800">
              <span className="text-[9.5px] font-bold text-slate-400">Color:</span>
              {UNIT_COLOR_SWATCHES.map((sw) => {
                const active = (fx.color ?? cue.color).toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    onClick={() => applyLaserFxPatchWithScope({ color: sw.hex }, { color: sw.hex })}
                    className={`w-5 h-5 rounded border cursor-pointer ${
                      active ? 'border-white scale-110 ring-2 ring-sky-400' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                );
              })}
              <input
                type="color"
                aria-label="Custom Laser Color"
                value={fx.color ?? cue.color}
                onChange={(e) =>
                  applyLaserFxPatchWithScope({ color: e.target.value }, { color: e.target.value })
                }
                className="w-5 h-5 rounded bg-slate-900 border border-slate-700 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => applyLaserFxPatchWithScope({ chop: !fx.chop })}
                className={`ml-auto px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                  fx.chop
                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                Chop {fx.chop ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-0.5" dir="ltr">
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9px] text-slate-300 font-semibold">
                  <span>{fx.chop || fx.laserPattern === 'strobe' ? 'Strobe Rate' : 'Speed'}</span>
                  <span className="font-mono-tabular text-sky-300">{(fx.speedMul ?? 1).toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.1}
                  value={fx.speedMul ?? 1}
                  onChange={(e) => applyLaserFxPatchWithScope({ speedMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9px] text-slate-400 font-semibold">
                  <span>Intensity</span>
                  <span className="font-mono-tabular text-amber-300">{Math.round((fx.intensityMul ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={fx.intensityMul ?? 1}
                  onChange={(e) => applyLaserFxPatchWithScope({ intensityMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9px] text-slate-400 font-semibold">
                  <span>Spread</span>
                  <span className="font-mono-tabular text-violet-300">{Math.round((fx.spreadMul ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={fx.spreadMul ?? 1}
                  onChange={(e) => applyLaserFxPatchWithScope({ spreadMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-violet-400 cursor-pointer"
                />
              </label>
            </div>
          </div>
          );
        })()}

        {cat === 'light' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div>
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-amber-300 mb-1">
                Fixture Mode
              </div>
              <div className="grid grid-cols-3 gap-1">
                {UNIT_LIGHT_MODES.map((m) => {
                  const active = (fx.lightMode ?? 'beam') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        updateSelectedPieceFx(
                          { enabled: true, lightMode: m.id },
                          { label: m.label }
                        )
                      }
                      className={`px-2 py-1.5 rounded border text-[10px] font-bold cursor-pointer ${
                        active
                          ? 'bg-amber-400 border-amber-300 text-slate-950'
                          : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:border-amber-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#283044]">
              <span className="text-[10px] font-bold text-slate-300">Color:</span>
              {UNIT_COLOR_SWATCHES.map((sw) => {
                const active = (fx.color ?? cue.color).toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => updateSelectedPieceFx({ color: sw.hex }, { color: sw.hex })}
                    className={`w-6 h-6 rounded border cursor-pointer ${
                      active ? 'border-white scale-110 ring-2 ring-amber-400' : 'border-slate-600'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                );
              })}
              <input
                type="color"
                aria-label="Custom Light Color"
                value={fx.color ?? cue.color}
                onChange={(e) =>
                  updateSelectedPieceFx({ color: e.target.value }, { color: e.target.value })
                }
                className="w-6 h-6 rounded bg-[#090c12] border border-[#334155] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => updateSelectedPieceFx({ chop: !fx.chop })}
                className={`ml-auto px-2.5 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  fx.chop
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-[#1d2434] border-[#323c52] text-slate-200'
                }`}
              >
                Chop {fx.chop ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2" dir="ltr">
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>{fx.chop || fx.lightMode === 'strobe' ? 'Strobe Rate' : 'Speed'}</span>
                  <span className="font-mono-tabular text-sky-300">{(fx.speedMul ?? 1).toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.1}
                  value={fx.speedMul ?? 1}
                  onChange={(e) => updateSelectedPieceFx({ speedMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Intensity</span>
                  <span className="font-mono-tabular text-amber-300">{Math.round((fx.intensityMul ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={fx.intensityMul ?? 1}
                  onChange={(e) => updateSelectedPieceFx({ intensityMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-amber-500 cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}

        {cat === 'pyro' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {UNIT_PYRO_MODES.map((m) => {
                const active = (fx.pyroMode ?? 'active') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      updateSelectedPieceFx(
                        { enabled: m.id !== 'off', pyroMode: m.id },
                        { label: m.label }
                      )
                    }
                    className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                      active
                        ? 'bg-orange-600 border-orange-700 text-white'
                        : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            <label className="flex flex-col gap-0.5" dir="ltr">
              <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                <span>Output Power</span>
                <span className="font-mono-tabular text-orange-300">{Math.round((fx.intensityMul ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.8}
                step={0.05}
                value={fx.intensityMul ?? 1}
                onChange={(e) => updateSelectedPieceFx({ intensityMul: Number(e.target.value) })}
                className="w-full h-1.5 accent-orange-400 cursor-pointer"
              />
            </label>
          </div>
        )}

        {cat === 'led' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  updateSelectedPieceFx({}, { ledUseMedia: !(cue.ledUseMedia ?? ledUseMedia) })
                }
                className={`px-2.5 py-1.5 rounded border text-[10px] font-bold cursor-pointer ${
                  (cue.ledUseMedia ?? ledUseMedia)
                    ? 'bg-indigo-600 text-white border-indigo-400'
                    : 'bg-[#1d2434] border-[#323c52] text-slate-200'
                }`}
              >
                {(cue.ledUseMedia ?? ledUseMedia) ? 'Video / Media' : 'Audio Shader'}
              </button>
              <label className="flex-1 flex flex-col gap-0.5" dir="ltr">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Brightness</span>
                  <span className="font-mono-tabular text-emerald-300">{Math.round((fx.intensityMul ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={fx.intensityMul ?? 1}
                  onChange={(e) => updateSelectedPieceFx({ intensityMul: Number(e.target.value) })}
                  className="w-full h-1.5 accent-emerald-600 cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderInspectorControls = (cue: TimelineCue) => {
    if (cue.targetBlockId) {
      return renderUnitInspectorControls(cue, stageTrackByBlockId.get(cue.targetBlockId));
    }
    const p: Partial<ConsoleState> = {
      ...consoleState,
      ...selectedEffectivePatch,
    };
    const activeGroups = {
      ...consoleState.activeGroups,
      ...(selectedEffectivePatch.activeGroups ?? {}),
    };
    const dmxGroups = {
      ...consoleState.dmxGroups,
      ...(selectedEffectivePatch.dmxGroups ?? {}),
    };

    const stageTrack = stageTracks.find(
      (tr) => tr.key === cue.track || (cue.targetBlockId && tr.blockId === cue.targetBlockId)
    );

    return (
      <div className="flex flex-col gap-2.5 text-[11px] text-slate-100">
        {renderUniversalScopeBar(cue)}
        {/* Clip Header & Timing Bar */}
        <div className="p-2 rounded-lg bg-[#111827] border border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-5 h-5 rounded flex items-center justify-center shrink-0 text-white shadow-xs"
                style={{ backgroundColor: cue.color }}
              >
                <TrackIcon trackId={cue.track} className="w-3 h-3" />
              </span>
              <input
                type="text"
                maxLength={32}
                value={cue.label}
                onChange={(e) =>
                  updateCue(cue.id, (prev) => ({ ...prev, label: e.target.value }))
                }
                aria-label={ui.clipName}
                className="min-w-0 flex-1 px-2 py-1 rounded bg-[#0b101b] border border-slate-700 text-xs font-bold text-slate-100 outline-none focus:border-cyan-400"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onFireCueNow(cue)}
                title={ui.previewBtn}
                className="h-7 px-2 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span className="hidden sm:inline">{ui.previewBtn}</span>
              </button>
              <button
                type="button"
                onClick={handleSplitSelected}
                disabled={!canSplitSelected}
                title={ui.splitBtn}
                className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed border border-slate-700 text-slate-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Scissors className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleDuplicateSelected}
                title={ui.duplicateBtn}
                className="h-7 w-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteCue(cue.id)}
                title={ui.deleteBtn}
                className="h-7 w-7 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {stageTrack && (
            <div className="flex flex-wrap items-center gap-1 text-[9.5px] text-slate-300">
              <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 font-semibold">
                {stageTrack.blockId ? ui.inShowBadge : 'Show Track'} · {stageTrack.label}
              </span>
              {cue.targetBlockId && (
                <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-300 font-semibold">
                  Auto-OFF after {formatCueDurationCompact(cue.durationSec ?? 2.5)}
                </span>
              )}
            </div>
          )}

          {/* Timing: Start, Duration (0.1s min + Min/Sec dialog), Fade */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5" dir="ltr">
            <div className="p-1.5 rounded bg-[#0b101b] border border-slate-800 flex flex-col gap-1">
              <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                {ui.startTime}
              </span>
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => handleNudgeCue(cue.id, -0.5)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer shrink-0"
                >
                  -0.5
                </button>
                <span className="font-mono-tabular text-[10.5px] font-bold text-cyan-400 whitespace-nowrap">
                  {cue.timeSec.toFixed(1)}s
                </span>
                <button
                  type="button"
                  onClick={() => handleNudgeCue(cue.id, +0.5)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer shrink-0"
                >
                  +0.5
                </button>
              </div>
            </div>

            <div className="p-1.5 rounded bg-[#0b101b] border border-slate-800 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                  {ui.clipDur}
                </span>
                <button
                  type="button"
                  data-testid="timecode-open-duration-modal"
                  onClick={() => openDurationModalForCue(cue)}
                  title="Set Minutes & Seconds (or hold clip)"
                  className="px-1 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 text-[9px] font-bold flex items-center gap-0.5 cursor-pointer"
                >
                  <Clock className="w-2.5 h-2.5" />
                  <span>m/s</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  data-testid="timecode-dur-minus-01"
                  onClick={() => applyClipDurationSec(cue.id, (cue.durationSec ?? 3) - 0.1)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer shrink-0"
                >
                  -0.1
                </button>
                <span data-testid="timecode-clip-duration-val" className="font-mono-tabular text-[10.5px] font-bold text-amber-300 whitespace-nowrap">
                  {formatCueDurationCompact(cue.durationSec ?? 3)}
                </span>
                <button
                  type="button"
                  data-testid="timecode-dur-plus-01"
                  onClick={() => applyClipDurationSec(cue.id, (cue.durationSec ?? 3) + 0.1)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-mono-tabular text-slate-200 cursor-pointer shrink-0"
                >
                  +0.1
                </button>
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 p-1.5 rounded bg-[#0b101b] border border-slate-800 flex flex-col gap-1">
              <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                {ui.fadeTime}
              </span>
              <div className="flex items-center gap-1 flex-wrap">
                {FADE_TIME_OPTIONS.map((f) => {
                  const active = Math.abs((cue.fadeSec ?? 0) - f) < 0.05;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => updateCue(cue.id, (prev) => ({ ...prev, fadeSec: f }))}
                      className={`px-1 py-0.5 rounded text-[9px] font-mono-tabular font-bold cursor-pointer border ${
                        active
                          ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {f}s
                    </button>
                  );
                })}
              </div>
              <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold mt-1">
                Fade Out
              </span>
              <div className="flex items-center gap-1 flex-wrap">
                {FADE_TIME_OPTIONS.map((f) => {
                  const active = Math.abs((cue.fadeOutSec ?? 0) - f) < 0.05;
                  return (
                    <button
                      key={`out-${f}`}
                      type="button"
                      data-testid={`tc-fadeout-${f}`}
                      onClick={() => updateCue(cue.id, (prev) => ({ ...prev, fadeOutSec: f }))}
                      className={`px-1 py-0.5 rounded text-[9px] font-mono-tabular font-bold cursor-pointer border ${
                        active
                          ? 'bg-fuchsia-500 border-fuchsia-400 text-slate-950'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {f}s
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* COMPONENT-SPECIFIC LIVE CONSOLE PARAMETERS */}
        {cue.track === 'lasers' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            {/* Sub-groups */}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['allLasers', 'All Lasers'],
                  ['ivlCurtains', 'IVL'],
                  ['skyLasers', 'Sky'],
                  ['beamBars', 'BeamBar'],
                ] as const
              ).map(([key, label]) => {
                const on = activeGroups[key] !== false;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      patchSelectedCueConsole({
                        activeGroups: { ...activeGroups, [key]: !on },
                      })
                    }
                    className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                      on
                        ? 'bg-sky-600 border-sky-700 text-white'
                        : 'bg-[#1a2030] border-[#2a3347] text-slate-300 hover:bg-[#232b40]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({
                    laserOverdriveHold: !p.laserOverdriveHold,
                  })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.laserOverdriveHold
                    ? 'bg-rose-600 border-rose-700 text-white'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-300 hover:bg-[#232b40]'
                }`}
              >
                OVERDRIVE
              </button>
            </div>

            {/* All P1..P17 Laser Patterns / Motifs (Compact Numbered Squares) */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="text-[10px] font-display font-bold uppercase tracking-wider text-cyan-300">
                  Motif / Pattern ({ALL_LASER_PATTERNS.length})
                </div>
                <span className="font-mono-tabular text-[9.5px] font-bold text-cyan-200 bg-cyan-500/15 border border-cyan-400/40 px-1.5 py-0.5 rounded whitespace-nowrap">
                  {getLaserPatternCode(p.laserPattern)} ·{' '}
                  {getLaserPatternLabel(p.laserPattern, language)}
                </span>
              </div>
              <div className="grid grid-cols-9 gap-0.5">
                {ALL_LASER_PATTERNS.map((pat) => {
                  const active = p.laserPattern === pat.id;
                  const patName = language === 'ar' ? pat.labelAr : pat.label;
                  return (
                    <button
                      key={pat.id}
                      type="button"
                      aria-pressed={active}
                      aria-label={`${pat.code} ${patName}`}
                      title={`${pat.code} — ${patName}`}
                      onClick={() =>
                        patchSelectedCueConsole(
                          { masterPower: true, laserPattern: pat.id },
                          { label: `${pat.code} ${patName}` }
                        )
                      }
                      className={`h-5.5 rounded border font-mono-tabular text-[8.5px] font-extrabold cursor-pointer flex items-center justify-center ${
                        active
                          ? 'bg-cyan-400 text-slate-950 border-cyan-200'
                          : pat.essential
                          ? 'bg-cyan-950/60 border-cyan-700/70 text-cyan-200 hover:bg-cyan-900/60'
                          : 'bg-[#171b24] border-[#293142] text-slate-300 hover:border-cyan-400'
                      }`}
                    >
                      {pat.code}
                    </button>
                  );
                })}
              </div>
              {p.laserPattern === 'logo_text' && (
                <input
                  type="text"
                  maxLength={18}
                  value={p.logoLasText ?? ''}
                  onChange={(e) => patchSelectedCueConsole({ logoLasText: e.target.value })}
                  placeholder="LogoLas Text (e.g. CDBPRO)"
                  className="mt-1.5 w-full px-2 py-1 rounded bg-[#090c12] border border-amber-400/70 text-xs font-display font-bold text-slate-100 outline-none focus:border-sky-500"
                />
              )}
            </div>

            {/* Laser Colors + Dual Split */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-display font-bold uppercase tracking-wider text-cyan-300">
                  Laser Color
                </span>
                <button
                  type="button"
                  onClick={() =>
                    patchSelectedCueConsole({
                      laserDualSplit: !(p.laserDualSplit ?? p.dualColorSplit),
                    })
                  }
                  className={`px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                    p.laserDualSplit ?? p.dualColorSplit
                      ? 'bg-fuchsia-600 border-fuchsia-400 text-white'
                      : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                  }`}
                >
                  Dual-Split
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {LASER_SWATCH_IDS.map((cid) => {
                  const bank = LASER_COLOR_BANKS[cid];
                  const active = (p.laserColorPalette ?? 'cyber_cyan') === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() =>
                        patchSelectedCueConsole(
                          { laserColorPalette: cid },
                          { color: bank.primary }
                        )
                      }
                      className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-cyan-500/25 border-cyan-400 text-white'
                          : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/30" style={{ background: bank.swatch }} />
                      <span className="truncate">{bank.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Laser Optics Sliders */}
            <div className="grid grid-cols-2 gap-2 pt-1" dir="ltr">
              {(
                [
                  ['beamSpread', 'Spread', p.beamSpread ?? 0.5],
                  ['patternRotate', 'Rotate', p.patternRotate ?? 0],
                  ['manualTiltHeight', 'Tilt Height', p.manualTiltHeight ?? 0.5],
                  ['movementSpeed', p.manualStrobeHold || p.laserPattern === 'strobe' ? 'Strobe / Speed' : 'Speed', p.movementSpeed ?? 0.5],
                ] as const
              ).map(([field, lbl, val]) => (
                <label key={field} className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                    <span>{lbl}</span>
                    <span className="font-mono-tabular text-cyan-300">{Math.round(val * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={val}
                    onChange={(e) =>
                      patchSelectedCueConsole({ [field]: Number(e.target.value) })
                    }
                    className="w-full h-1.5 accent-cyan-400 cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {cue.track === 'lighting' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({
                    activeGroups: { ...activeGroups, movingHeads: !activeGroups.movingHeads },
                  })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  activeGroups.movingHeads
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-300'
                }`}
              >
                Moving Heads: {activeGroups.movingHeads ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ manualStrobeHold: !p.manualStrobeHold })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.manualStrobeHold
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                STROBE
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ manualBlinderHold: !p.manualBlinderHold })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.manualBlinderHold
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                BLINDER
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ tiltBeatAutoActive: !p.tiltBeatAutoActive })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.tiltBeatAutoActive
                    ? 'bg-sky-600 border-sky-700 text-white'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                Tilt Beat
              </button>
            </div>

            {/* Light Color Banks */}
            <div>
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-amber-300 mb-1">
                Lights / Beam Color
              </div>
              <div className="grid grid-cols-4 gap-1">
                {LIGHT_SWATCH_IDS.map((cid) => {
                  const bank = LIGHT_COLOR_BANKS[cid];
                  const active = (p.lightColorPalette ?? 'pure_white') === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() =>
                        patchSelectedCueConsole(
                          { lightColorPalette: cid },
                          { color: bank.primary, label: bank.label }
                        )
                      }
                      className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-amber-500/25 border-amber-400 text-white'
                          : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/30" style={{ background: bank.swatch }} />
                      <span className="truncate">{bank.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Gobos & Movement */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <div className="text-[10px] font-display font-bold uppercase tracking-wider text-amber-300 mb-1">
                  Gobo Pattern
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {GOBO_PATTERNS.map((g) => {
                    const active = (p.goboPattern ?? 'none') === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() =>
                          patchSelectedCueConsole({ goboPattern: g.id as GoboPatternId })
                        }
                        className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold cursor-pointer ${
                          active
                            ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                            : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-display font-bold uppercase tracking-wider text-amber-300 mb-1">
                  Movement Mode
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MOVEMENT_PRESETS.map((m) => {
                    const active = (p.movementPreset ?? 'sweep') === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => patchSelectedCueConsole({ movementPreset: m.id })}
                        className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold cursor-pointer ${
                          active
                            ? 'bg-sky-600 text-white border-sky-700 font-bold'
                            : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Optics Toggles */}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['prismGobo', 'Prism'],
                  ['chopShutter', 'Chop Shutter'],
                  ['beamTwist', 'Beam Twist'],
                  ['verticalSweep', 'V-Sweep'],
                  ['horizontalPanScan', 'H-Pan Scan'],
                ] as const
              ).map(([field, label]) => {
                const on = Boolean(p[field]);
                return (
                  <button
                    key={field}
                    type="button"
                    onClick={() => patchSelectedCueConsole({ [field]: !on })}
                    className={`px-2 py-1 rounded border text-[9.5px] font-semibold cursor-pointer ${
                      on
                        ? 'bg-sky-600 border-sky-700 text-white'
                        : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* XY Aim & Optics Sliders */}
            <div className="grid grid-cols-2 gap-2" dir="ltr">
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Pan Aim (X)</span>
                  <span className="font-mono-tabular text-amber-300">
                    {Math.round((p.moverPanOffset ?? 0) * 100)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={p.moverPanOffset ?? 0}
                  onChange={(e) =>
                    patchSelectedCueConsole({ moverPanOffset: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Tilt Aim (Y)</span>
                  <span className="font-mono-tabular text-amber-300">
                    {Math.round((p.moverTiltOffset ?? 0) * 100)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={p.moverTiltOffset ?? 0}
                  onChange={(e) =>
                    patchSelectedCueConsole({ moverTiltOffset: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Beam Zoom</span>
                  <span className="font-mono-tabular text-amber-300">
                    {Math.round((p.beamZoom ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={1.65}
                  step={0.05}
                  value={p.beamZoom ?? 1}
                  onChange={(e) =>
                    patchSelectedCueConsole({ beamZoom: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Move Speed</span>
                  <span className="font-mono-tabular text-amber-300">
                    {Math.round((p.movementSpeed ?? 0.5) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={p.movementSpeed ?? 0.5}
                  onChange={(e) =>
                    patchSelectedCueConsole({ movementSpeed: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-600 cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}

        {cue.track === 'led' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({
                    activeGroups: { ...activeGroups, ledWall: !activeGroups.ledWall },
                  })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  activeGroups.ledWall
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-300'
                }`}
              >
                LED Wall: {activeGroups.ledWall ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({}, { ledUseMedia: !(cue.ledUseMedia ?? ledUseMedia) })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  (cue.ledUseMedia ?? ledUseMedia)
                    ? 'bg-indigo-600 text-white border-indigo-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                {(cue.ledUseMedia ?? ledUseMedia) ? 'Video / Media' : 'Audio Shader'}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ ledBrandBanner: !p.ledBrandBanner })
                }
                className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.ledBrandBanner
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                DJ Banner
              </button>
            </div>

            <div>
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-emerald-300 mb-1">
                LED Color / Theme
              </div>
              <div className="grid grid-cols-4 gap-1">
                {LED_SWATCH_IDS.map((cid) => {
                  const bank = LED_COLOR_BANKS[cid];
                  const active = (p.ledColorPalette ?? 'original') === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() =>
                        patchSelectedCueConsole(
                          { ledColorPalette: cid },
                          { color: bank.primary, label: `LED: ${bank.label}` }
                        )
                      }
                      className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-emerald-500/25 border-emerald-400 text-white'
                          : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/30" style={{ background: bank.swatch }} />
                      <span className="truncate">{bank.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" dir="ltr">
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>LED Brightness</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round((p.ledBrightness ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={2}
                  step={0.05}
                  value={p.ledBrightness ?? 1}
                  onChange={(e) =>
                    patchSelectedCueConsole({ ledBrightness: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[9.5px] text-slate-300 font-semibold">DJ Name / Text</span>
                <input
                  type="text"
                  maxLength={18}
                  value={p.logoLasText ?? ''}
                  onChange={(e) => patchSelectedCueConsole({ logoLasText: e.target.value })}
                  placeholder="CDBPRO"
                  className="px-2 py-1 rounded bg-[#090c12] border border-[#334155] text-xs font-display font-bold text-slate-100 outline-none focus:border-emerald-400"
                />
              </label>
            </div>
          </div>
        )}

        {cue.track === 'fx' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10.5px] font-display font-bold uppercase tracking-wider text-rose-300">
                {ui.fxInspectorTitle} ({formatCueDurationCompact(cue.durationSec ?? 2.5)})
              </span>
              <button
                type="button"
                onClick={() => onFireCueNow(cue)}
                className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10.5px] shadow-xs cursor-pointer"
              >
                {ui.testFxLive}
              </button>
            </div>

            {groundPyroCount === 0 && onQuickPlacePyro ? (
              <div className="p-2 rounded-md bg-orange-950/60 border border-orange-500/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span className="text-[10.5px] text-orange-100 font-medium leading-snug">
                  {ui.noPyroRigWarn}
                </span>
                <button
                  type="button"
                  onClick={onQuickPlacePyro}
                  className="px-2.5 py-1.5 rounded bg-orange-500 hover:bg-orange-400 text-slate-950 font-bold text-[10.5px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {ui.placePyroRigBtn}
                </button>
              </div>
            ) : (
              <div className="text-[10px] text-emerald-300 font-semibold">
                ✓ {ui.fxRigReady} ({groundPyroCount})
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, flamesBurst: !p.flamesBurst },
                    !p.flamesBurst ? { label: ui.fxBtn.flames, color: '#f97316' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.flamesBurst
                    ? 'bg-orange-600 text-white border-orange-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.flames}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, flameCannonHold: !p.flameCannonHold },
                    !p.flameCannonHold ? { label: ui.fxBtn.flameCannon, color: '#ef4444' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.flameCannonHold
                    ? 'bg-red-600 text-white border-red-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.flameCannon}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, cryoBurst: !p.cryoBurst },
                    !p.cryoBurst ? { label: ui.fxBtn.cryo, color: '#0284c7' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.cryoBurst
                    ? 'bg-sky-600 text-white border-sky-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.cryo}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, sparksBurst: !p.sparksBurst },
                    !p.sparksBurst ? { label: ui.fxBtn.sparks, color: '#ca8a04' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.sparksBurst
                    ? 'bg-amber-500 text-slate-950 border-amber-600'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.sparks}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true },
                    {
                      triggerFireworks: !cue.triggerFireworks,
                      ...(!cue.triggerFireworks ? { label: ui.fxBtn.fireworks, color: '#d97706' } : {}),
                    }
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  cue.triggerFireworks || cue.action === 'fireworks'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.fireworks}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true },
                    {
                      triggerStreamers: !cue.triggerStreamers,
                      ...(!cue.triggerStreamers ? { label: ui.fxBtn.streamers, color: '#c026d3' } : {}),
                    }
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  cue.triggerStreamers || cue.action === 'streamers' || cue.action === 'confetti'
                    ? 'bg-fuchsia-600 text-white border-fuchsia-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.streamers}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, waterfallPyroActive: !p.waterfallPyroActive },
                    !p.waterfallPyroActive ? { label: ui.fxBtn.waterfall, color: '#f59e0b' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.waterfallPyroActive
                    ? 'bg-amber-500 text-slate-950 border-amber-600'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.waterfall}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, megaSmokeActive: !p.megaSmokeActive },
                    !p.megaSmokeActive ? { label: ui.fxBtn.smoke, color: '#64748b' } : undefined
                  )
                }
                className={`px-2 py-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                  p.megaSmokeActive
                    ? 'bg-slate-200 text-slate-950 border-white'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                }`}
              >
                {ui.fxBtn.smoke}
              </button>
            </div>

            <label className="flex flex-col gap-0.5" dir="ltr">
              <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                <span>{ui.fxHazeLabel}</span>
                <span className="font-mono-tabular text-rose-300">
                  {Math.round((p.hazeDensity ?? 0.4) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={p.hazeDensity ?? 0.4}
                onChange={(e) =>
                  patchSelectedCueConsole({ hazeDensity: Number(e.target.value) })
                }
                className="w-full h-1.5 accent-rose-400 cursor-pointer"
              />
            </label>
          </div>
        )}

        {cue.track === 'crowd' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div>
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-pink-300 mb-1">
                Crowd LED Wristbands Mode
              </div>
              <div className="grid grid-cols-5 gap-1">
                {WRISTBAND_MODES.map((wm) => {
                  const active = (p.wristbandMode ?? 'off') === wm.id;
                  return (
                    <button
                      key={wm.id}
                      type="button"
                      onClick={() =>
                        patchSelectedCueConsole(
                          { wristbandMode: wm.id as WristbandModeId },
                          { label: `Bands: ${wm.label}` }
                        )
                      }
                      className={`px-1.5 py-1.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                        active
                          ? 'bg-pink-600 text-white border-pink-700'
                          : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                      }`}
                    >
                      {wm.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ arenaBalloonsActive: !p.arenaBalloonsActive })
                }
                className={`px-2.5 py-1.5 rounded border text-[10px] font-bold cursor-pointer ${
                  p.arenaBalloonsActive
                    ? 'bg-sky-600 text-white border-sky-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                Arena Balloons: {p.arenaBalloonsActive ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ kineticWaveActive: !p.kineticWaveActive })
                }
                className={`px-2.5 py-1.5 rounded border text-[10px] font-bold cursor-pointer ${
                  p.kineticWaveActive
                    ? 'bg-violet-600 text-white border-violet-700'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                Kinetic Wave: {p.kineticWaveActive ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}

        {cue.track === 'master' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: !p.masterPower },
                    {
                      label: !p.masterPower ? 'POWER ON' : 'BLACKOUT',
                      color: !p.masterPower ? '#10b981' : '#ef4444',
                    }
                  )
                }
                className={`px-2.5 py-1 rounded border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer ${
                  p.masterPower !== false
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-rose-600 text-white border-rose-700'
                }`}
              >
                <Power className="w-3 h-3" />
                <span>{p.masterPower !== false ? 'POWER ON' : 'BLACKOUT'}</span>
              </button>

              {resolveDmxGroupDefs(consoleState).map((grp) => {
                const on = dmxGroups[grp.id] !== false;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() =>
                      patchSelectedCueConsole({
                        dmxGroups: { ...dmxGroups, [grp.id]: !on },
                      })
                    }
                    style={
                      on
                        ? { backgroundColor: grp.color, borderColor: grp.color }
                        : undefined
                    }
                    className={`px-2 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                      on
                        ? 'text-white'
                        : 'bg-[#1a2030] border-[#2a3347] text-slate-300'
                    }`}
                  >
                    {grp.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2" dir="ltr">
              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Dimmer</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round((p.masterDimmer ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={p.masterDimmer ?? 1}
                  onChange={(e) =>
                    patchSelectedCueConsole({ masterDimmer: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Haze</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round((p.hazeDensity ?? 0.4) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={p.hazeDensity ?? 0.4}
                  onChange={(e) =>
                    patchSelectedCueConsole({ hazeDensity: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                  <span>Bloom</span>
                  <span className="font-mono-tabular text-emerald-300">
                    {Math.round((p.bloomStrength ?? 0.8) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={p.bloomStrength ?? 0.8}
                  onChange={(e) =>
                    patchSelectedCueConsole({ bloomStrength: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </label>
            </div>

            {/* 1-Tap Macro Presets */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    {
                      masterPower: true,
                      beamSpread: 0.14,
                      beamZoom: 0.55,
                      movementSpeed: 0.94,
                      patternRotate: 0.72,
                      manualTiltHeight: 0.86,
                      manualStrobeHold: true,
                    },
                    { label: 'BUILD-UP', color: '#f59e0b' }
                  )
                }
                className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 text-[10px] font-bold cursor-pointer"
              >
                Build-Up Macro
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    {
                      masterPower: true,
                      masterDimmer: 1.0,
                      laserPattern: 'x_beams',
                      laserOverdriveHold: true,
                      cryoBurst: true,
                      flamesBurst: true,
                      beamSpread: 0.65,
                      beamZoom: 1.15,
                    },
                    { label: 'HEAVY DROP!', color: '#f43f5e', triggerHeavyDrop: true, triggerFireworks: true }
                  )
                }
                className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/50 text-rose-200 text-[10px] font-bold cursor-pointer"
              >
                Heavy Drop Macro
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { masterPower: true, masterDimmer: 0.05, manualStrobeHold: false },
                    { label: 'FAKEOUT 95%', color: '#64748b' }
                  )
                }
                className="px-2 py-1 rounded bg-[#1d2434] hover:bg-[#273046] border border-[#323c52] text-slate-200 text-[10px] font-bold cursor-pointer"
              >
                Fakeout 95%
              </button>
            </div>
          </div>
        )}

        {cue.track === 'camera' && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
            <div className="text-[10px] font-display font-bold uppercase tracking-wider text-violet-300">
              Camera Angle & Motion
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
              {CAMERA_OPTIONS.map((cam) => {
                const active = !p.cinemaOrbit && (p.activeCamPreset ?? 'front') === cam.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() =>
                      patchSelectedCueConsole(
                        { cinemaOrbit: false, activeCamPreset: cam.id },
                        { label: `Cam: ${cam.label}` }
                      )
                    }
                    className={`px-2 py-1.5 rounded border text-[10px] font-bold cursor-pointer ${
                      active
                        ? 'bg-violet-600 text-white border-violet-700'
                        : 'bg-[#1a2030] border-[#2a3347] text-slate-200 hover:bg-[#232b40]'
                    }`}
                  >
                    {cam.label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole(
                    { cinemaOrbit: !p.cinemaOrbit },
                    { label: !p.cinemaOrbit ? 'Cam: Cinema Orbit' : `Cam: ${p.activeCamPreset ?? 'front'}` }
                  )
                }
                className={`px-2.5 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.cinemaOrbit
                    ? 'bg-fuchsia-600 border-fuchsia-700 text-white'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                Cinema Orbit: {p.cinemaOrbit ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  patchSelectedCueConsole({ bassShakeEnabled: !p.bassShakeEnabled })
                }
                className={`px-2.5 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                  p.bassShakeEnabled
                    ? 'bg-sky-600 border-sky-700 text-white'
                    : 'bg-[#1a2030] border-[#2a3347] text-slate-200'
                }`}
              >
                Bass Shake: {p.bassShakeEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderBatchInspectorControls = () => {
    const count = selectedCuesList.length;
    const laserCues = selectedCuesList.filter(
      (c) =>
        (c.targetBlockId && stageTrackByBlockId.get(c.targetBlockId)?.fxCategory === 'laser') ||
        c.track === 'lasers'
    );
    const lightCues = selectedCuesList.filter(
      (c) =>
        (c.targetBlockId && stageTrackByBlockId.get(c.targetBlockId)?.fxCategory === 'light') ||
        c.track === 'lighting'
    );
    const pyroCues = selectedCuesList.filter(
      (c) =>
        (c.targetBlockId && stageTrackByBlockId.get(c.targetBlockId)?.fxCategory === 'pyro') ||
        c.track === 'fx'
    );
    const ledCues = selectedCuesList.filter(
      (c) =>
        (c.targetBlockId && stageTrackByBlockId.get(c.targetBlockId)?.fxCategory === 'led') ||
        c.track === 'led'
    );
    const unlockedCount = selectedCuesList.filter((c) => !isCueLockedInShow(show, c)).length;
    const sampleCue = selectedCuesList[0];
    const sampleFx: PieceFxConfig = sampleCue?.pieceFx ?? {};
    const avgDuration =
      Math.round(
        (selectedCuesList.reduce((sum, c) => sum + clampCueDurationSec(c.durationSec ?? 3), 0) /
          Math.max(1, count)) *
          10
      ) / 10;
    const beatSec = Math.round((60 / Math.max(40, show.bpm || 128)) * 100) / 100;

    return (
      <div data-testid="timecode-batch-inspector" className="flex flex-col gap-2.5 text-[11px] text-slate-100">
        {/* Batch Summary & Action Bar */}
        <div className="p-2.5 rounded-lg bg-[#111827] border border-cyan-500/40 shadow-sm space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950 font-mono-tabular text-[10px] font-bold">
                  {count} Selected
                </span>
                <span className="font-display text-[11px] font-bold text-slate-100 truncate">
                  {ui.batchEditorTitle}
                </span>
              </div>
              <div className="text-[9.5px] font-mono-tabular text-slate-400 mt-0.5 flex flex-wrap gap-2">
                {laserCues.length > 0 && <span className="text-cyan-400 font-semibold">{laserCues.length} Lasers</span>}
                {lightCues.length > 0 && <span className="text-amber-400 font-semibold">{lightCues.length} Lights</span>}
                {pyroCues.length > 0 && <span className="text-rose-400 font-semibold">{pyroCues.length} Pyro</span>}
                {ledCues.length > 0 && <span className="text-emerald-400 font-semibold">{ledCues.length} LED</span>}
                {unlockedCount < count && (
                  <span className="text-amber-400 font-semibold">({count - unlockedCount} locked skipped)</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => previewCuesOnStage(selectedCuesList)}
                className="h-7 px-2 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span>{ui.previewAllBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => handleBatchPatchPieceFx({ enabled: true })}
                className="h-7 px-2 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-bold cursor-pointer"
              >
                ALL ON
              </button>
              <button
                type="button"
                data-testid="tc-batch-open-duration-modal"
                onClick={() => {
                  if (sampleCue) openDurationModalForCue(sampleCue);
                }}
                title="Set exact Duration / Start / Fades for all selected cues"
                className="h-7 px-2 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Clock className="w-3 h-3" />
                <span>m/s</span>
              </button>
              <button
                type="button"
                onClick={() => handleBatchPatchPieceFx({ enabled: false })}
                className="h-7 px-2 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300 text-[10px] font-bold cursor-pointer"
              >
                ALL OFF
              </button>
              <button
                type="button"
                onClick={handleBatchDuplicateSelected}
                title="Duplicate all selected at playhead"
                className="h-7 w-7 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleBatchDeleteSelected}
                disabled={unlockedCount === 0}
                title="Delete all selected"
                className="h-7 w-7 rounded bg-rose-950/60 hover:bg-rose-900/70 disabled:opacity-35 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Batch Timing, Duration, Fade & Chase Builder */}
        <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2" dir="ltr">
          <div className="text-[10px] font-display font-bold uppercase tracking-wider text-cyan-300">
            Timing · Duration · Chase Stagger
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={handleBatchAlignStartsToPlayhead}
              className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-[10px] font-bold cursor-pointer"
            >
              Align Starts @ Playhead
            </button>
            {[-0.5, -0.1, 0.1, 0.5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleBatchShiftStarts(d)}
                className="px-1.5 py-1 rounded bg-[#1a2030] hover:bg-[#232b40] border border-[#2a3347] text-slate-200 font-mono-tabular text-[10px] font-bold cursor-pointer"
              >
                {d > 0 ? `+${d}s` : `${d}s`}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="p-1.5 rounded bg-[#10141e] border border-[#262e40] space-y-1">
              <div className="flex items-center justify-between text-[9.5px] font-semibold text-slate-300">
                <span>Uniform Duration</span>
                <span className="font-mono-tabular text-amber-300 font-bold">{avgDuration.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={MIN_CUE_DURATION_SEC}
                max={Math.min(60, duration)}
                step={0.1}
                value={Math.min(60, avgDuration)}
                onChange={(e) => handleBatchSetDuration(Number(e.target.value))}
                className="w-full h-1.5 accent-amber-400 cursor-pointer"
              />
              <div className="flex flex-wrap gap-1">
                {[0.5, 1, 2, 4, 8].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => handleBatchSetDuration(sec)}
                    className="px-1.5 py-0.5 rounded bg-[#1b2232] hover:bg-amber-500/20 border border-[#2d374c] text-[9.5px] font-mono-tabular font-bold text-slate-200 cursor-pointer"
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="p-1.5 rounded bg-[#10141e] border border-[#262e40] space-y-1.5">
              <div className="flex items-center justify-between text-[9.5px] font-semibold text-slate-300">
                <span>Uniform Fade In</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {FADE_TIME_OPTIONS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => handleBatchSetFade(f)}
                    className="px-1.5 py-1 rounded bg-[#1b2232] hover:bg-cyan-500/20 border border-[#2d374c] text-[9.5px] font-mono-tabular font-bold text-slate-200 cursor-pointer"
                  >
                    {f}s
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[9.5px] font-semibold text-slate-300 pt-0.5">
                <span>Uniform Fade Out</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {FADE_TIME_OPTIONS.map((f) => (
                  <button
                    key={`fo-${f}`}
                    type="button"
                    onClick={() => handleBatchSetFadeOut(f)}
                    className="px-1.5 py-1 rounded bg-[#1b2232] hover:bg-fuchsia-500/20 border border-[#2d374c] text-[9.5px] font-mono-tabular font-bold text-fuchsia-200 cursor-pointer"
                  >
                    {f}s
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="p-1.5 rounded bg-violet-950/40 border border-violet-500/40 flex flex-wrap items-center gap-1">
            <span className="text-[9.5px] font-bold text-violet-200 mr-1">Chase Delay:</span>
            {[
              { label: '+0.1s', step: 0.1 },
              { label: '+0.25s', step: 0.25 },
              { label: '+0.5s', step: 0.5 },
              { label: '+1 Beat', step: beatSec },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => handleBatchChaseStagger(opt.step)}
                className="px-2 py-0.5 rounded bg-violet-950/60 hover:bg-violet-600 hover:text-white border border-violet-500/50 text-violet-200 text-[9.5px] font-mono-tabular font-bold cursor-pointer transition-colors"
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setChaseReverse((v) => !v)}
              className={`ml-auto px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer ${
                chaseReverse
                  ? 'bg-violet-600 border-violet-400 text-white'
                  : 'bg-[#1a2030] border-violet-500/40 text-violet-300'
              }`}
            >
              {chaseReverse ? 'Reverse L←R' : 'Order L→R'}
            </button>
          </div>
        </div>

        {/* Universal Color, Chop & Speed / Intensity / Spread */}
        <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-300">Batch Color:</span>
            {UNIT_COLOR_SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                title={`Set all selected to ${sw.label}`}
                onClick={() => handleBatchPatchPieceFx({ color: sw.hex }, { color: sw.hex })}
                className="w-6 h-6 rounded border border-slate-500 hover:scale-110 transition-transform cursor-pointer"
                style={{ backgroundColor: sw.hex }}
              />
            ))}
            <input
              type="color"
              aria-label="Custom Batch Color"
              value={sampleFx.color ?? sampleCue?.color ?? '#00f0ff'}
              onChange={(e) =>
                handleBatchPatchPieceFx({ color: e.target.value }, { color: e.target.value })
              }
              className="w-6 h-6 rounded bg-[#090c12] border border-[#334155] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleBatchPatchPieceFx({ chop: true })}
              className="ml-auto px-2 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-bold cursor-pointer"
            >
              Chop ON
            </button>
            <button
              type="button"
              onClick={() => handleBatchPatchPieceFx({ chop: false })}
              className="px-2 py-1 rounded bg-[#1d2434] hover:bg-[#273046] border border-[#323c52] text-slate-200 text-[10px] font-bold cursor-pointer"
            >
              Chop OFF
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2" dir="ltr">
            <label className="flex flex-col gap-0.5">
              <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                <span>Speed</span>
                <span className="font-mono-tabular text-sky-300">{(sampleFx.speedMul ?? 1).toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.2}
                step={0.1}
                value={sampleFx.speedMul ?? 1}
                onChange={(e) => handleBatchPatchPieceFx({ speedMul: Number(e.target.value) })}
                className="w-full h-1.5 accent-sky-400 cursor-pointer"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                <span>Intensity</span>
                <span className="font-mono-tabular text-amber-300">{Math.round((sampleFx.intensityMul ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.8}
                step={0.05}
                value={sampleFx.intensityMul ?? 1}
                onChange={(e) => handleBatchPatchPieceFx({ intensityMul: Number(e.target.value) })}
                className="w-full h-1.5 accent-amber-400 cursor-pointer"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <div className="flex justify-between text-[9.5px] text-slate-300 font-semibold">
                <span>Spread</span>
                <span className="font-mono-tabular text-violet-300">{Math.round((sampleFx.spreadMul ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.0}
                step={0.05}
                value={sampleFx.spreadMul ?? 1}
                onChange={(e) => handleBatchPatchPieceFx({ spreadMul: Number(e.target.value) })}
                className="w-full h-1.5 accent-violet-400 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Batch Laser Pattern Selector — All P1..P17 Compact Numbered Squares */}
        {laserCues.length > 0 && (
          <div className="p-2 rounded-lg bg-[#111827] text-slate-100 border border-slate-800 space-y-1.5">
            <div className="text-[9.5px] font-display font-bold uppercase tracking-wider text-sky-400">
              {language === 'ar'
                ? `تطبيق شكل الليزر على ${laserCues.length} محدد`
                : `Apply Laser Pattern to ${laserCues.length} Selected`}
            </div>
            <div className="grid grid-cols-9 gap-0.5">
              {ALL_LASER_PATTERNS.map((pat) => {
                const patName = language === 'ar' ? pat.labelAr : pat.label;
                return (
                  <button
                    key={pat.id}
                    type="button"
                    aria-label={`${pat.code} ${patName}`}
                    title={`${pat.code} — ${patName}`}
                    onClick={() =>
                      handleBatchPatchPieceFx(
                        { enabled: true, laserPattern: pat.id },
                        { label: `${pat.code} ${patName}` },
                        'laser'
                      )
                    }
                    className={`h-5.5 rounded border font-mono-tabular text-[8.5px] font-extrabold cursor-pointer transition-colors flex items-center justify-center ${
                      pat.essential
                        ? 'bg-cyan-950/60 hover:bg-cyan-400 hover:text-slate-950 border-cyan-700/70 text-cyan-200'
                        : 'bg-[#171b24] hover:bg-cyan-400 hover:text-slate-950 border-[#293142] text-slate-300'
                    }`}
                  >
                    {pat.code}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Batch Lights / Blinders Mode Selector */}
        {lightCues.length > 0 && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-1.5">
            <div className="text-[10px] font-display font-bold uppercase tracking-wider text-amber-300">
              Apply Mode to {lightCues.length} Selected Lights / Blinders
            </div>
            <div className="grid grid-cols-3 gap-1">
              {UNIT_LIGHT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    handleBatchPatchPieceFx(
                      { enabled: true, lightMode: m.id },
                      { label: m.label },
                      'light'
                    )
                  }
                  className="px-2 py-1.5 rounded border bg-[#1b2232] hover:bg-amber-400 hover:text-slate-950 border-[#2f3a52] text-slate-100 text-[10px] font-bold cursor-pointer transition-colors"
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Batch Pyro Mode Selector */}
        {pyroCues.length > 0 && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] space-y-1.5">
            <div className="text-[10px] font-display font-bold uppercase tracking-wider text-rose-300">
              Apply Mode to {pyroCues.length} Selected Pyro
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {UNIT_PYRO_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    handleBatchPatchPieceFx(
                      { enabled: m.id !== 'off', pyroMode: m.id },
                      { label: m.label },
                      'pyro'
                    )
                  }
                  className="px-2 py-1.5 rounded border bg-[#1b2232] hover:bg-orange-500 hover:text-slate-950 border-[#2f3a52] text-slate-100 text-[10px] font-bold cursor-pointer transition-colors"
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Batch LED Mode Selector */}
        {ledCues.length > 0 && (
          <div className="p-2.5 rounded-lg bg-[#141925] text-slate-100 border border-[#283044] flex items-center gap-2">
            <span className="text-[10px] font-display font-bold uppercase tracking-wider text-emerald-300">
              LED ({ledCues.length}):
            </span>
            <button
              type="button"
              onClick={() => handleBatchPatchPieceFx({ enabled: true }, { ledUseMedia: true }, 'led')}
              className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold cursor-pointer"
            >
              Video / Media
            </button>
            <button
              type="button"
              onClick={() => handleBatchPatchPieceFx({ enabled: true }, { ledUseMedia: false }, 'led')}
              className="px-2.5 py-1 rounded bg-[#1d2434] hover:bg-[#273046] border border-[#323c52] text-slate-200 text-[10px] font-bold cursor-pointer"
            >
              Audio Shader
            </button>
          </div>
        )}
      </div>
    );
  };

  const durationModalCue = durationModalCueId
    ? show.cues.find((c) => c.id === durationModalCueId) ?? null
    : null;
  const durationDraftTotalSec = durationDraftExactSec;
  const setDurationDraftFromSec = (nextSec: number) => {
    const clamped = Math.max(MIN_CUE_DURATION_SEC, Math.min(3600, Math.round(nextSec * 100) / 100));
    setDurationDraftExactSec(clamped);
  };
  const longPressMenuCue = longPressMenu
    ? show.cues.find((c) => c.id === longPressMenu.cueId) ?? null
    : null;
  const isLandscapeLayout = orientationMode === 'landscape';
  const durationDisplayVal = secToDurationUnit(durationDraftTotalSec, show.bpm, durationUnit);

  return (
    <section
      role="region"
      aria-label="Timecode Show Timeline"
      data-testid="timecode-fullscreen-console"
      data-orientation={orientationMode}
      data-preview-visible={previewVisible ? 'true' : 'false'}
      className={`fixed inset-x-0 bottom-0 z-[80] w-screen ${
        previewVisible
          ? isLandscapeLayout
            ? 'h-[66dvh] border-t border-[#2a3142] shadow-[0_-12px_36px_rgba(0,0,0,0.65)]'
            : 'h-[70dvh] border-t border-[#2a3142] shadow-[0_-12px_36px_rgba(0,0,0,0.65)]'
          : 'top-0 h-dvh'
      } bg-[#0a0c11] flex flex-col overflow-hidden tc-no-callout overscroll-none text-slate-100`}
    >
      {/* 1. Compact Industrial Hardware Transport Bar */}
      <header className="tc-hardware-header px-2 sm:px-3 py-1.5 bg-[#11151d] border-b border-[#252b38] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 shrink-0 min-h-[44px]">
        {/* Row 1 (Mobile) / Left (Desktop): Console Title + REC + Timecode + BPM + Quick Mobile Orientation/Close */}
        <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="hidden lg:flex items-center gap-1.5 pr-1.5 border-r border-[#252b38]">
              <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
              <span className="font-display text-[11px] font-bold tracking-[0.14em] uppercase text-slate-100 whitespace-nowrap">
                {ui.title}
              </span>
            </div>

            {isRecording && (
              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-mono-tabular text-[9px] font-bold tracking-wider flex items-center gap-1 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                REC
              </span>
            )}

            <button
              type="button"
              onClick={cycleTimeFormat}
              title={ui.clockModeHint}
              aria-label="Toggle Timecode Display Format"
              dir="ltr"
              className="h-8 sm:h-7.5 font-mono-tabular text-[11px] sm:text-xs font-bold px-2 rounded bg-[#07090d] hover:bg-[#141923] border border-cyan-500/40 text-cyan-300 whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>
                {formatClock(playheadSec)}
                <span className="hidden xl:inline text-slate-500"> / {formatClock(duration)}</span>
              </span>
              <span className="text-[8.5px] font-semibold px-1 py-0.5 rounded bg-cyan-500/15 text-cyan-300 leading-none">
                {timeFormat === 'smpte' ? 'SMPTE' : timeFormat === 'beats' ? 'BEAT' : 'SEC'}
              </span>
            </button>

            {timeFormat === 'smpte' && (
              <select
                data-testid="tc-fps-select"
                value={String(activeFps)}
                onChange={(e) => {
                  const val = Number(e.target.value) as SmpteFps;
                  if (val === 24 || val === 25 || val === 29.97 || val === 30) {
                    commitShow({ ...show, smpteFps: val });
                  }
                }}
                aria-label="SMPTE Frame Rate"
                dir="ltr"
                className="hidden sm:block h-8 sm:h-7.5 px-1 rounded bg-[#07090d] border border-[#252b38] font-mono-tabular text-[10px] font-bold text-cyan-200 outline-none focus:border-cyan-400 cursor-pointer"
              >
                <option value="24">24fps</option>
                <option value="25">25fps</option>
                <option value="29.97">29.97DF</option>
                <option value="30">30fps</option>
              </select>
            )}

            <div
              className="flex items-center h-8 sm:h-7.5 rounded bg-[#07090d] border border-[#252b38] overflow-hidden shrink-0"
              dir="ltr"
            >
              <input
                type="number"
                min={40}
                max={240}
                value={bpmDraft}
                onChange={(e) => setBpmDraft(e.target.value)}
                onBlur={() => {
                  const parsed = Number(bpmDraft);
                  if (!Number.isFinite(parsed) || bpmDraft.trim() === '') {
                    setBpmDraft(String(Math.round(show.bpm)));
                    return;
                  }
                  const nextBpm = Math.max(40, Math.min(240, Math.round(parsed)));
                  setBpmDraft(String(nextBpm));
                  if (nextBpm !== Math.round(show.bpm)) {
                    commitShow({ ...show, bpm: nextBpm });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    setBpmDraft(String(Math.round(show.bpm)));
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                aria-label="Show BPM"
                className="w-10 h-full bg-transparent text-center font-mono-tabular text-[11px] font-bold text-amber-300 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="pr-1.5 text-[8.5px] font-mono-tabular font-semibold text-slate-400">BPM</span>
            </div>
          </div>

          <div className="flex sm:hidden items-center gap-1 shrink-0">
            {onTogglePreview && (
              <button
                type="button"
                data-testid="tc-preview-toggle-mobile"
                onClick={onTogglePreview}
                aria-pressed={previewVisible}
                title={previewVisible ? 'Hide Live 3D Preview' : 'Show Live 3D Preview'}
                aria-label={previewVisible ? 'Hide Live 3D Preview' : 'Show Live 3D Preview'}
                className={`h-8 w-8 rounded border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  previewVisible
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-[#181d28] border-[#2a3142] text-slate-300'
                }`}
              >
                {previewVisible ? <Box className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleOrientation}
              title={isLandscapeLayout ? 'Switch to Portrait Console Layout' : 'Switch to Landscape Widescreen Layout'}
              aria-label={isLandscapeLayout ? 'Switch to Portrait' : 'Switch to Landscape'}
              className={`h-8 w-8 rounded border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                isLandscapeLayout
                  ? 'bg-[#181d28] border-[#2a3142] text-cyan-300'
                  : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
              }`}
            >
              {isLandscapeLayout ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Timecode Timeline"
              className="h-8 w-8 rounded bg-[#181d28] border border-[#2a3142] text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2 (Mobile) / Right (Desktop): Transport & Tools */}
        <div className="flex items-center gap-1 min-w-0 w-full sm:w-auto justify-between sm:justify-start lg:justify-end overflow-x-auto no-scrollbar">
          <button
            type="button"
            data-testid="tc-play-btn"
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause Timeline' : 'Play Timeline'}
            className={`h-8 sm:h-7.5 px-2.5 lg:px-3 rounded text-[10.5px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
              isPlaying
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.3)]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{isPlaying ? ui.pause : ui.play}</span>
          </button>

          <button
            type="button"
            data-testid="tc-stop-btn"
            onClick={onStop}
            aria-label="Stop Timeline"
            className="h-7.5 w-7.5 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Square className="w-3 h-3" />
          </button>

          <button
            type="button"
            data-testid="tc-loop-btn"
            onClick={onToggleLoop}
            aria-pressed={loopEnabled}
            title={ui.loop}
            aria-label={ui.loop}
            className={`h-7.5 w-7.5 sm:w-auto sm:px-2 rounded text-[10px] font-bold border flex items-center justify-center gap-1 shrink-0 cursor-pointer ${
              loopEnabled
                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                : 'bg-[#181d28] border-[#2a3142] text-slate-300 hover:bg-[#232a3a]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{ui.loop}</span>
          </button>

          <button
            type="button"
            data-testid="tc-snap-toggle"
            onClick={() => setSnapEnabled((s) => !s)}
            aria-pressed={snapEnabled}
            title="Toggle Magnetic Beat Snap"
            aria-label="Toggle Magnetic Beat Snap"
            className={`h-7.5 w-7.5 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
              snapEnabled
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                : 'bg-[#181d28] border-[#2a3142] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <select
            data-testid="tc-snap-subdiv"
            value={snapSubdiv}
            onChange={(e) => {
              const next = e.target.value as SnapSubdivision;
              setSnapSubdiv(next);
              if (next !== 'off' && !snapEnabled) setSnapEnabled(true);
            }}
            aria-label="Snap Subdivision"
            dir="ltr"
            className="hidden md:block h-7.5 px-1 rounded bg-[#181d28] border border-[#2a3142] text-[10px] font-mono-tabular font-bold text-cyan-200 outline-none focus:border-cyan-400 cursor-pointer shrink-0"
          >
            <option value="off">Snap Off</option>
            <option value="bar">1 Bar</option>
            <option value="beat">1 Beat</option>
            <option value="half">1/2 Beat</option>
            <option value="quarter">1/4 Beat</option>
          </select>

          <div className="flex items-center rounded bg-[#181d28] border border-[#2a3142] overflow-hidden shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoCount === 0}
              title={ui.undoBtn}
              aria-label={ui.undoBtn}
              className="h-7.5 w-7 flex items-center justify-center text-slate-200 hover:bg-[#232a3a] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoCount === 0}
              title={ui.redoBtn}
              aria-label={ui.redoBtn}
              className="h-7.5 w-7 border-l border-[#2a3142] flex items-center justify-center text-slate-200 hover:bg-[#232a3a] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="tc-autocue-btn"
            onClick={handleAutoCuePlacedStage}
            title="Auto-populate individual cues for all fixtures placed on stage"
            aria-label={language === 'ar' ? 'توزيع تلقائي' : 'Auto-Cue'}
            className="h-7.5 px-2 rounded bg-violet-600/90 hover:bg-violet-500 border border-violet-400/60 text-[10px] font-bold text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3 text-amber-300" />
            <span className="hidden lg:inline">{language === 'ar' ? 'توزيع تلقائي' : 'Auto-Cue'}</span>
          </button>

          <button
            type="button"
            onClick={handleCaptureFullConsole}
            title={ui.captureLive}
            aria-label={ui.captureLive}
            className="hidden md:flex h-7.5 px-2 rounded bg-emerald-500/90 hover:bg-emerald-400 border border-emerald-400/70 text-slate-950 text-[10px] font-bold items-center gap-1 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{ui.captureLive}</span>
          </button>

          <button
            type="button"
            data-testid="tc-tools-toggle"
            onClick={() => setToolsOpen((v) => !v)}
            aria-expanded={toolsOpen}
            title={language === 'ar' ? 'أدوات' : language === 'fr' ? 'Outils' : 'Tools'}
            aria-label={language === 'ar' ? 'أدوات' : language === 'fr' ? 'Outils' : 'Tools'}
            className={`h-7.5 px-2 rounded border text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
              toolsOpen
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-[#181d28] hover:bg-[#232a3a] border-[#2a3142] text-slate-200'
            }`}
          >
            <Sliders className="w-3 h-3" />
            <span className="hidden lg:inline">{language === 'ar' ? 'أدوات' : language === 'fr' ? 'Outils' : 'Tools'}</span>
          </button>

          <button
            type="button"
            data-testid="tc-inspector-toggle"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-pressed={inspectorOpen}
            title="Toggle Clip Effect Inspector"
            className={`h-7.5 px-2 rounded border text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
              inspectorOpen
                ? 'bg-amber-500 border-amber-400 text-slate-950'
                : 'bg-[#181d28] hover:bg-[#232a3a] border-[#2a3142] text-amber-300'
            }`}
          >
            <Zap className="w-3 h-3" />
            <span className="hidden lg:inline">{selectedCueIds.length > 1 ? `FX (${selectedCueIds.length})` : 'FX'}</span>
          </button>

          {onTogglePreview && (
            <button
              type="button"
              data-testid="tc-preview-toggle"
              onClick={onTogglePreview}
              aria-pressed={previewVisible}
              title={previewVisible ? 'Hide Live 3D Stage Preview' : 'Show Live 3D Stage Preview'}
              aria-label={previewVisible ? 'Hide Live 3D Stage Preview' : 'Show Live 3D Stage Preview'}
              className={`hidden sm:flex h-7.5 px-2 rounded border text-[10px] font-bold items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                previewVisible
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                  : 'bg-[#181d28] hover:bg-[#232a3a] border-[#2a3142] text-slate-300'
              }`}
            >
              {previewVisible ? <Box className="w-3.5 h-3.5 text-cyan-300" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
              <span className="hidden lg:inline">{previewVisible ? '3D ON' : '3D'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="tc-orientation-toggle"
            onClick={handleToggleOrientation}
            title={isLandscapeLayout ? 'Switch to Portrait Console Layout' : 'Switch to Landscape Widescreen Layout'}
            aria-label={isLandscapeLayout ? 'Switch to Portrait' : 'Switch to Landscape'}
            className={`hidden sm:flex h-7.5 px-2 rounded border text-[10px] font-bold items-center gap-1 shrink-0 cursor-pointer transition-colors ${
              isLandscapeLayout
                ? 'bg-[#181d28] hover:bg-[#232a3a] border-[#2a3142] text-cyan-300'
                : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
            }`}
          >
            {isLandscapeLayout ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline">{isLandscapeLayout ? 'Landscape' : 'Portrait'}</span>
          </button>

          <button
            type="button"
            data-testid="tc-close-btn"
            onClick={onClose}
            aria-label="Close Timecode Timeline"
            className="hidden sm:flex h-7.5 w-7.5 rounded bg-[#181d28] hover:bg-rose-950/80 border border-[#2a3142] hover:border-rose-500/60 text-slate-300 hover:text-rose-300 items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Collapsible Pro Tools & Batch Strip */}
      {toolsOpen && (
        <div className="px-2.5 sm:px-3 py-1.5 bg-[#0e1118] border-b border-[#252b38] flex flex-wrap items-center gap-1.5 shrink-0">
          <input
            type="text"
            value={show.name}
            maxLength={50}
            onChange={(e) => commitShow({ ...show, name: e.target.value })}
            aria-label="Show Name"
            className="w-28 sm:w-40 h-7 px-2 rounded bg-[#07090d] border border-[#2a3142] text-[10.5px] font-medium text-slate-100 outline-none focus:border-cyan-400"
          />

          <label className="flex items-center gap-1 text-[10px] text-slate-300 font-semibold h-7 px-1.5 rounded bg-[#141822] border border-[#2a3142]">
            <span>{ui.showDuration}</span>
            <input
              type="number"
              min={8}
              max={MAX_SHOW_DURATION_SEC}
              value={Math.round(show.durationSec)}
              onChange={(e) => {
                const v = Math.max(8, Math.min(MAX_SHOW_DURATION_SEC, Number(e.target.value) || 32));
                commitShow({ ...show, durationSec: v });
              }}
              className="w-11 text-center bg-transparent text-slate-100 font-mono-tabular text-[10.5px] outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span>s</span>
          </label>

          {onUploadMusic && (
            <>
              <input
                ref={audioImportRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadMusic(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                data-testid="tc-import-audio-btn"
                onClick={() => audioImportRef.current?.click()}
                className="h-7 px-2 rounded bg-fuchsia-950/60 hover:bg-fuchsia-900/70 border border-fuchsia-500/40 text-fuchsia-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Music className="w-3 h-3" />
                <span>{hasAudioTrack ? 'Change MP3' : 'Import MP3'}</span>
              </button>
            </>
          )}

          {hasAudioTrack && (
            <button
              type="button"
              onClick={onToggleSyncWithTrack}
              aria-pressed={syncWithTrack}
              title={`Sync playhead with ${trackName}`}
              className={`h-7 px-2 rounded text-[10px] font-semibold border cursor-pointer truncate max-w-[110px] ${
                syncWithTrack
                  ? 'bg-fuchsia-600 border-fuchsia-400 text-white'
                  : 'bg-[#181d28] border-[#2a3142] text-slate-300'
              }`}
            >
              MP3: {syncWithTrack ? 'ON' : 'OFF'}
            </button>
          )}

          <div className="flex items-center rounded bg-[#181d28] border border-[#2a3142] overflow-hidden" dir="ltr">
            <button
              type="button"
              data-testid="tc-loop-in-btn"
              onClick={() => {
                const next = clampLoopBrace(playheadSec, show.loopEndSec ?? duration, duration, 0.5);
                commitShow({ ...show, loopStartSec: next.startSec, loopEndSec: next.endSec });
              }}
              title="Set Loop In at Playhead"
              className="h-7 px-1.5 text-[9.5px] font-mono-tabular font-bold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              [In
            </button>
            <button
              type="button"
              data-testid="tc-loop-out-btn"
              onClick={() => {
                const next = clampLoopBrace(show.loopStartSec ?? 0, playheadSec, duration, 0.5);
                commitShow({ ...show, loopStartSec: next.startSec, loopEndSec: next.endSec });
              }}
              title="Set Loop Out at Playhead"
              className="h-7 px-1.5 border-l border-[#2a3142] text-[9.5px] font-mono-tabular font-bold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              Out]
            </button>
            {hasCustomLoopBrace && (
              <button
                type="button"
                data-testid="tc-loop-reset-btn"
                onClick={() => {
                  const { loopStartSec: _ls, loopEndSec: _le, ...rest } = show;
                  void _ls;
                  void _le;
                  commitShow(rest);
                }}
                title="Reset Loop Region"
                className="h-7 px-1.5 border-l border-[#2a3142] text-[9.5px] font-bold text-slate-300 hover:text-white hover:bg-[#232a3a] cursor-pointer"
              >
                ×
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="tc-follow-toggle"
            onClick={() => setFollowPlayhead((v) => !v)}
            aria-pressed={followPlayhead}
            title="Auto-scroll timeline to follow playhead"
            className={`h-7 px-2 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              followPlayhead
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-[#181d28] border-[#2a3142] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="w-3 h-3" />
            <span>Follow</span>
          </button>

          <button
            type="button"
            onClick={handleSplitSelected}
            disabled={!canSplitSelected}
            title={ui.splitBtn}
            className="h-7 px-2 rounded bg-[#181d28] hover:bg-[#232a3a] disabled:opacity-30 disabled:cursor-not-allowed border border-[#2a3142] text-slate-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3 h-3" />
            <span>{ui.splitBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleAddMarker}
            title={ui.addMarkerBtn}
            aria-label={ui.addMarkerBtn}
            className="h-7 px-2 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Bookmark className="w-3 h-3" />
            <span>{ui.addMarkerBtn}</span>
          </button>

          <div className="flex items-center rounded bg-[#181d28] border border-[#2a3142] overflow-hidden" dir="ltr">
            <button
              type="button"
              onClick={() => handleCycleZoom(-1)}
              disabled={timelineZoom <= ZOOM_STEPS[0]}
              aria-label="Zoom Out Timeline"
              className="h-7 w-6.5 flex items-center justify-center text-slate-200 hover:bg-[#232a3a] disabled:opacity-30 cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="px-1.5 text-[9.5px] font-mono-tabular text-cyan-300 font-bold">
              {timelineZoom}x
            </span>
            <button
              type="button"
              onClick={() => handleCycleZoom(1)}
              disabled={timelineZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              aria-label="Zoom In Timeline"
              className="h-7 w-6.5 flex items-center justify-center text-slate-200 hover:bg-[#232a3a] disabled:opacity-30 cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="tc-multiselect-toggle"
            onClick={() => setMultiSelectMode((v) => !v)}
            aria-pressed={multiSelectMode}
            className={`h-7 px-2 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              multiSelectMode
                ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                : 'bg-[#181d28] border-[#2a3142] text-slate-200 hover:bg-[#232a3a]'
            }`}
          >
            <CheckSquare className="w-3 h-3" />
            <span>{ui.multiSelectBtn}</span>
            {selectedCueIds.length > 0 && (
              <span className="px-1 rounded bg-black/25 font-mono-tabular text-[8.5px]">{selectedCueIds.length}</span>
            )}
          </button>

          <button
            type="button"
            data-testid="tc-select-all"
            onClick={() => handleSelectScope('all')}
            disabled={show.cues.length === 0}
            className="h-7 px-2 rounded bg-[#141822] hover:bg-[#1e2432] disabled:opacity-35 border border-[#2a3142] text-[10px] font-semibold text-slate-200 cursor-pointer"
          >
            {ui.selectAllBtn} ({show.cues.length})
          </button>
          <button
            type="button"
            data-testid="tc-select-lasers"
            onClick={() => handleSelectScope('lasers')}
            className="h-7 px-2 rounded bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-500/40 text-[10px] font-semibold text-cyan-300 cursor-pointer"
          >
            {ui.selectLasersBtn}
          </button>
          <button
            type="button"
            data-testid="tc-select-lights"
            onClick={() => handleSelectScope('lights')}
            className="h-7 px-2 rounded bg-amber-950/60 hover:bg-amber-900/70 border border-amber-500/40 text-[10px] font-semibold text-amber-300 cursor-pointer"
          >
            {ui.selectLightsBtn}
          </button>
          {selectedCueIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleBatchCopySelected}
                className="h-7 px-2 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-[10px] font-semibold text-slate-200 cursor-pointer"
              >
                Copy
              </button>
              {clipboardCues.length > 0 && (
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="h-7 px-2 rounded bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                >
                  Paste ({clipboardCues.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedCueIds([])}
                className="h-7 px-2 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-[10px] font-semibold text-slate-300 cursor-pointer"
              >
                {ui.clearSelBtn}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (show.cues.length > 0) {
                setConfirmAction('demo');
              } else {
                commitShow(buildPresetFestivalIntroShow());
                onSeek(0);
              }
            }}
            className="h-7 px-2 rounded bg-[#181d28] hover:bg-amber-500/20 border border-[#2a3142] text-amber-300 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>{ui.demo}</span>
          </button>

          <button
            type="button"
            data-testid="tc-clear-all-btn"
            onClick={() => setConfirmAction('clear_all')}
            title={ui.clearAll}
            aria-label={ui.clearAll}
            className="h-7 w-7 rounded bg-[#181d28] hover:bg-rose-950/70 border border-[#2a3142] text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            data-testid="tc-phaser-toggle"
            onClick={() => setPhaserOpen((v) => !v)}
            aria-pressed={phaserOpen}
            className={`h-7 px-2 rounded border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              phaserOpen
                ? 'bg-violet-500 border-violet-400 text-slate-950'
                : 'bg-[#181d28] border-[#2a3142] text-violet-300 hover:bg-violet-500/20'
            }`}
          >
            <Activity className="w-3 h-3" />
            <span>Phaser</span>
          </button>

          <button
            type="button"
            data-testid="tc-export-cuesheet-csv"
            onClick={handleExportCueSheetCsv}
            title="Export Cue Sheet CSV"
            className="h-7 px-2 rounded bg-[#181d28] hover:bg-emerald-500/20 border border-[#2a3142] text-emerald-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <FileSpreadsheet className="w-3 h-3" />
            <span>Cue Sheet CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            title="Export Timecode JSON"
            aria-label="Export Timecode JSON"
            className="h-7 w-7 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-slate-200 flex items-center justify-center cursor-pointer"
          >
            <Download className="w-3 h-3" />
          </button>

          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            title="Import Timecode JSON"
            aria-label="Import Timecode JSON"
            className="h-7 w-7 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-slate-200 flex items-center justify-center cursor-pointer"
          >
            <Upload className="w-3 h-3" />
          </button>

          {placedUnitTracks.length > 0 && (
            <div className="flex items-center gap-1 ml-auto">
              {placedUnitTracks.some((tr) => tr.fxCategory === 'laser') && (
                <button
                  type="button"
                  data-testid="tc-batch-add-lasers"
                  onClick={() => handleBatchAddTracks('laser')}
                  className="h-7 px-2 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[9.5px] font-bold cursor-pointer"
                >
                  {ui.addAllLasers}
                </button>
              )}
              {placedUnitTracks.some((tr) => tr.fxCategory === 'light') && (
                <button
                  type="button"
                  data-testid="tc-batch-add-lights"
                  onClick={() => handleBatchAddTracks('light')}
                  className="h-7 px-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[9.5px] font-bold cursor-pointer"
                >
                  {ui.addAllLights}
                </button>
              )}
              <button
                type="button"
                data-testid="tc-batch-add-all"
                onClick={() => handleBatchAddTracks('all')}
                className="h-7 px-2 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[9.5px] font-bold cursor-pointer"
              >
                {ui.addAllStage}
              </button>
            </div>
          )}
        </div>
      )}

      {/* grandMA3-style Phaser & Multi-Step Effect Generator */}
      {phaserOpen && (
        <div
          data-testid="tc-phaser-panel"
          className="px-2.5 sm:px-3 py-2 bg-[#111521] border-b border-violet-500/40 flex flex-wrap items-center gap-2 shrink-0"
        >
          <span className="text-[10px] font-display font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1 shrink-0">
            <Activity className="w-3.5 h-3.5 text-violet-400" />
            <span>Phaser</span>
          </span>
          <div className="flex items-center gap-1 flex-wrap">
            {PHASER_SHAPE_META.map((shape) => {
              const active = phaserCfg.shape === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  data-testid={`phaser-shape-${shape.id}`}
                  onClick={() => setPhaserCfg((prev) => ({ ...prev, shape: shape.id }))}
                  className={`h-6.5 px-2 rounded text-[10px] font-bold border cursor-pointer transition-colors ${
                    active
                      ? 'text-slate-950 border-white/70'
                      : 'bg-[#181d2a] border-[#2b3348] text-slate-200 hover:bg-[#232a3d]'
                  }`}
                  style={active ? { backgroundColor: shape.accent } : undefined}
                >
                  {shape.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-300 flex-wrap" dir="ltr">
            <label className="flex items-center gap-1 bg-[#181d2a] border border-[#2b3348] rounded px-1.5 h-6.5">
              <span className="text-slate-400">Wings</span>
              <select
                value={phaserCfg.wings}
                onChange={(e) =>
                  setPhaserCfg((prev) => ({
                    ...prev,
                    wings: Number(e.target.value) as 1 | 2 | 4,
                  }))
                }
                className="bg-transparent text-slate-100 font-mono-tabular outline-none cursor-pointer"
              >
                <option value={1} className="bg-[#111521]">1</option>
                <option value={2} className="bg-[#111521]">2</option>
                <option value={4} className="bg-[#111521]">4</option>
              </select>
            </label>
            <label className="flex items-center gap-1 bg-[#181d2a] border border-[#2b3348] rounded px-1.5 h-6.5">
              <span className="text-slate-400">Phase</span>
              <input
                type="number"
                min={0}
                max={360}
                step={15}
                value={phaserCfg.phaseOffsetDeg}
                onChange={(e) =>
                  setPhaserCfg((prev) => ({
                    ...prev,
                    phaseOffsetDeg: Math.max(0, Math.min(360, Number(e.target.value) || 0)),
                  }))
                }
                className="w-10 bg-transparent text-slate-100 font-mono-tabular text-center outline-none"
              />
              <span className="text-slate-500">°</span>
            </label>
            <label className="flex items-center gap-1 bg-[#181d2a] border border-[#2b3348] rounded px-1.5 h-6.5">
              <span className="text-slate-400">Speed</span>
              <input
                type="number"
                min={0.25}
                max={4}
                step={0.25}
                value={phaserCfg.speedHz}
                onChange={(e) =>
                  setPhaserCfg((prev) => ({
                    ...prev,
                    speedHz: Math.max(0.25, Math.min(4, Number(e.target.value) || 1)),
                  }))
                }
                className="w-10 bg-transparent text-slate-100 font-mono-tabular text-center outline-none"
              />
              <span className="text-slate-500">x</span>
            </label>
            <label className="flex items-center gap-1 bg-[#181d2a] border border-[#2b3348] rounded px-1.5 h-6.5">
              <span className="text-slate-400">Steps</span>
              <input
                type="number"
                min={2}
                max={8}
                step={1}
                value={phaserCfg.steps}
                onChange={(e) =>
                  setPhaserCfg((prev) => ({
                    ...prev,
                    steps: Math.max(2, Math.min(8, Math.round(Number(e.target.value) || 4))),
                  }))
                }
                className="w-8 bg-transparent text-slate-100 font-mono-tabular text-center outline-none"
              />
            </label>
          </div>
          <button
            type="button"
            data-testid="phaser-bake-btn"
            onClick={handleBakePhaser}
            className="h-6.5 px-2.5 rounded bg-violet-500 hover:bg-violet-400 text-slate-950 text-[10px] font-bold flex items-center gap-1 cursor-pointer ml-auto"
          >
            <Sparkles className="w-3 h-3" />
            <span>Bake to Timeline</span>
          </button>
        </div>
      )}

      {importError && (
        <div className="px-3 py-1 bg-rose-950/85 border-b border-rose-700/60 text-rose-200 text-[10.5px] font-medium shrink-0">
          {importError}
        </div>
      )}

      {/* Slim Secondary Strip: View Switcher + Compact Zoom + Quick Add Stage Fixtures */}
      <div className="px-2 sm:px-3 py-1 bg-[#0d1017] border-b border-[#202633] flex items-center gap-2 shrink-0 min-h-[34px]">
        <div className="flex items-center rounded bg-[#07090d] border border-[#252b38] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('tracks')}
            className={`h-6 px-2 rounded text-[9.5px] font-bold flex items-center gap-1 cursor-pointer ${
              viewMode === 'tracks' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span className="hidden sm:inline">{ui.allTracksTab}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cuesheet')}
            className={`h-6 px-2 rounded text-[9.5px] font-bold flex items-center gap-1 cursor-pointer ${
              viewMode === 'cuesheet' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Table2 className="w-3 h-3" />
            <span className="hidden sm:inline">{ui.cueSheetTab}</span>
          </button>
        </div>

        <div className="flex items-center rounded bg-[#07090d] border border-[#252b38] overflow-hidden shrink-0" dir="ltr">
          <button
            type="button"
            onClick={() => handleCycleZoom(-1)}
            disabled={timelineZoom <= ZOOM_STEPS[0]}
            aria-label="Zoom Out"
            className="h-6 w-6 flex items-center justify-center text-slate-300 hover:bg-[#1a1f2b] disabled:opacity-30 cursor-pointer"
          >
            <ZoomOut className="w-2.5 h-2.5" />
          </button>
          <span className="px-1.5 text-[9px] font-mono-tabular text-cyan-300 font-bold">
            {timelineZoom}x
          </span>
          <button
            type="button"
            onClick={() => handleCycleZoom(1)}
            disabled={timelineZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            aria-label="Zoom In"
            className="h-6 w-6 flex items-center justify-center text-slate-300 hover:bg-[#1a1f2b] disabled:opacity-30 cursor-pointer"
          >
            <ZoomIn className="w-2.5 h-2.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-[#252b38] shrink-0" />

        {/* Quick Edit Bar */}
        {(selectedCueIds.length > 0 || clipboardCues.length > 0) && (
          <div
            data-testid="tc-quick-edit-bar"
            className="flex items-center gap-1 shrink-0 pr-1.5 border-r border-[#252b38]"
          >
            <button
              type="button"
              data-testid="tc-bar-copy"
              disabled={selectedCueIds.length === 0}
              onClick={handleBatchCopySelected}
              title={language === 'ar' ? 'نسخ (Ctrl+C)' : 'Copy (Ctrl+C)'}
              aria-label="Copy selected cues"
              className="h-6 px-1.5 rounded bg-[#141a26] hover:bg-sky-500/20 disabled:opacity-30 border border-[#2a3448] hover:border-sky-400/60 text-sky-300 text-[9.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span className="hidden md:inline">{language === 'ar' ? 'نسخ' : 'Copy'}</span>
            </button>
            <button
              type="button"
              data-testid="tc-bar-paste"
              disabled={clipboardCues.length === 0}
              onClick={handlePasteClipboard}
              title={language === 'ar' ? 'لصق (Ctrl+V)' : 'Paste at Playhead (Ctrl+V)'}
              aria-label="Paste copied cues"
              className="h-6 px-1.5 rounded bg-[#141a26] hover:bg-emerald-500/20 disabled:opacity-30 border border-[#2a3448] hover:border-emerald-400/60 text-emerald-300 text-[9.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ClipboardPaste className="w-3 h-3" />
              <span className="hidden md:inline">
                {language === 'ar' ? 'لصق' : 'Paste'}
                {clipboardCues.length > 1 ? ` (${clipboardCues.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              data-testid="tc-bar-dup"
              disabled={selectedCueIds.length === 0}
              onClick={handleDuplicateSelected}
              title={language === 'ar' ? 'مضاعفة (Ctrl+D)' : 'Duplicate (Ctrl+D)'}
              aria-label="Duplicate selected cue"
              className="h-6 px-1.5 rounded bg-[#141a26] hover:bg-cyan-500/20 disabled:opacity-30 border border-[#2a3448] hover:border-cyan-400/60 text-cyan-300 text-[9.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <CopyPlus className="w-3 h-3" />
              <span className="hidden lg:inline">Dup</span>
            </button>
            <button
              type="button"
              data-testid="tc-bar-split"
              disabled={!canSplitSelected}
              onClick={handleSplitSelected}
              title={language === 'ar' ? 'قص عند المؤشر (S)' : 'Crop / Split at Playhead (S)'}
              aria-label="Crop or split clip at playhead"
              className="h-6 px-1.5 rounded bg-[#141a26] hover:bg-violet-500/20 disabled:opacity-30 border border-[#2a3448] hover:border-violet-400/60 text-violet-300 text-[9.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Scissors className="w-3 h-3" />
              <span className="hidden lg:inline">Crop</span>
            </button>
            {selectedCue && (
              <button
                type="button"
                data-testid="tc-bar-timing"
                onClick={() => openDurationModalForCue(selectedCue)}
                title="Start / End / Duration / Fade In / Fade Out"
                aria-label="Edit clip In, Out, Duration and Fades"
                className="h-6 px-1.5 rounded bg-[#141a26] hover:bg-amber-500/20 border border-[#2a3448] hover:border-amber-400/60 text-amber-300 text-[9.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Clock className="w-3 h-3" />
                <span className="hidden md:inline">In/Out</span>
              </button>
            )}
            <button
              type="button"
              data-testid="tc-bar-delete"
              disabled={selectedCueIds.length === 0}
              onClick={handleBatchDeleteSelected}
              title={language === 'ar' ? 'حذف' : 'Delete (Del)'}
              aria-label="Delete selected cues"
              className="h-6 w-6 rounded bg-rose-950/50 hover:bg-rose-900/70 disabled:opacity-30 border border-rose-500/35 text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar">
          {fixtureSections.length > 0 && (
            <div className="flex items-center gap-1 pr-1.5 mr-1 border-r border-[#2a3347] shrink-0">
              {fixtureSections.map((sec) => (
                <div
                  key={sec.key}
                  className="inline-flex items-center h-6 rounded border bg-[#191529] border-violet-500/45 overflow-hidden shrink-0"
                >
                  <button
                    type="button"
                    data-testid={`tc-section-select-${sec.blockType}`}
                    onClick={() => handleSelectSection(sec)}
                    title={
                      language === 'ar'
                        ? `تحديد سكسيون ${sec.label} (${sec.tracks.length} أجهزة)`
                        : `Select section ${sec.label} (${sec.tracks.length} units) to edit all together`
                    }
                    className="h-full px-2 text-[9.5px] font-bold text-violet-200 hover:bg-violet-500/25 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: sec.accent }} />
                    <span>{sec.label}</span>
                    <span className="px-1 rounded bg-violet-500/30 font-mono-tabular text-[8.5px] text-white">
                      ×{sec.tracks.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid={`tc-section-add-${sec.blockType}`}
                    onClick={() => handleAddSectionClip(sec)}
                    title={
                      language === 'ar'
                        ? `إضافة كليب متزامن لكل ${sec.label} (${sec.tracks.length})`
                        : `Add synced clip to all ${sec.tracks.length} ${sec.label} units at playhead`
                    }
                    aria-label={`Add clip to all ${sec.tracks.length} ${sec.label}`}
                    className="h-full px-1.5 border-l border-violet-500/40 text-violet-200 hover:bg-violet-500 hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {placedUnitTracks.length === 0 ? (
            <span className="text-[10px] text-slate-400 truncate">
              {language === 'ar'
                ? 'اسحب تأثيراً · حرك أفقياً أو بين المسارات'
                : 'Drag cues · Move across time or tracks'}
            </span>
          ) : (
            placedUnitTracks.map((tr) => (
              <button
                key={tr.key}
                type="button"
                data-testid={`tc-quick-add-${tr.blockId}`}
                onClick={() => handleAddStageTrackClip(tr)}
                title={`Quick-add cue to ${tr.label}`}
                className="h-6 px-2 rounded border bg-[#141822] hover:bg-[#1c2230] border-[#262d3d] hover:border-cyan-400/60 text-[9.5px] font-semibold text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: tr.accent }} />
                <span>{tr.label}</span>
              </button>
            ))
          )}
        </div>

        <span className="text-[9.5px] font-mono-tabular text-slate-400 whitespace-nowrap shrink-0">
          {show.cues.length} cues{selectedCueIds.length > 1 ? ` · ${selectedCueIds.length} sel` : ''}
        </span>
      </div>

      {/* 2. Main Console Workspace: Flex Row (Landscape) / Flex Col (Portrait) */}
      <div
        className={`relative flex-1 min-h-0 flex overflow-hidden ${
          isLandscapeLayout ? 'flex-row' : 'flex-col'
        }`}
      >
        {/* PRIMARY TIMELINE / CUE SHEET AREA */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#0a0c11]">
          {/* Multi-Track Timeline View */}
          <div
            ref={timelineScrollRef}
            className={`flex-1 min-h-0 overflow-auto console-scroll bg-[#0a0c11] overscroll-contain ${
              viewMode === 'tracks' ? 'block' : 'hidden'
            }`}
            dir="ltr"
          >
            <div
              className="flex items-stretch w-full min-h-full"
              style={{
                width: timelineZoom === 1 ? '100%' : `${Math.round(timelineZoom * 100)}%`,
                minWidth: `${Math.round((isLandscapeLayout ? 820 : 620) * timelineZoom)}px`,
              }}
            >
              {/* Left Sticky Track Headers */}
              <div className="sticky left-0 z-40 shrink-0 w-[166px] sm:w-[208px] bg-[#10141c] border-r border-[#252b38] flex flex-col min-h-full shadow-[6px_0_18px_rgba(0,0,0,0.35)]">
                {/* Corner Waveform/Audio Header */}
                <div className="sticky top-0 z-40 h-[76px] px-2.5 py-2 flex flex-col justify-between border-b border-[#2a3142] bg-[#131722] shrink-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9px] font-display font-bold uppercase tracking-[0.14em] text-cyan-400 truncate">
                      {hasAudioTrack ? ui.waveform : ui.beatGrid}
                    </span>
                    <span className="text-[8.5px] font-mono-tabular text-slate-400 shrink-0">
                      {Math.round(show.bpm)} BPM
                    </span>
                  </div>
                  <div className="text-[9.5px] font-semibold text-slate-300 truncate">
                    {hasAudioTrack && trackName ? trackName : show.name}
                  </div>
                  <div className="flex items-center justify-between text-[8px] font-mono-tabular text-slate-500">
                    <span>M · S · Z</span>
                    <span>{displayTracks.length} tracks</span>
                  </div>
                </div>

                {/* Fixture & Channel Track Headers */}
                {displayTracks.map((st) => {
                  const trackCues = show.cues
                    .filter((c) =>
                      st.blockId
                        ? c.targetBlockId === st.blockId
                        : (!c.targetBlockId || !stageTrackByBlockId.has(c.targetBlockId)) &&
                          c.track === st.trackId
                    )
                    .sort((a, b) => a.timeSec - b.timeSec);
                  const laneEnds: number[] = [];
                  for (const cue of trackCues) {
                    const startPct = (cue.timeSec / duration) * 100;
                    const durPct = ((cue.durationSec ?? 2.5) / duration) * 100;
                    const widthPct = Math.max(0.8, durPct);
                    let lane = laneEnds.findIndex((end) => startPct >= end + 0.3);
                    if (lane === -1) lane = laneEnds.length;
                    const clampedLane = Math.min(5, lane);
                    laneEnds[clampedLane] = Math.max(
                      laneEnds[clampedLane] ?? 0,
                      startPct + widthPct
                    );
                  }
                  const laneCount = Math.max(1, Math.min(6, laneEnds.length));
                  const rowHeightPx = laneCount === 1 ? 52 : laneCount === 2 ? 70 : 12 + laneCount * 26;
                  const isMuted = Boolean(
                    show.mutedRowKeys?.includes(st.key) || show.mutedTracks?.includes(st.trackId)
                  );
                  const isSolo = Boolean(
                    show.soloRowKeys?.includes(st.key) || show.soloTracks?.includes(st.trackId)
                  );
                  const isLocked = isTrackRowLockedInShow(show, st.key, st.trackId);
                  const isZoneMuted = isZoneMutedInShow(show, st.key);
                  const trackActive = isTrackRowActiveInShow(show, st.key, st.trackId);

                  return (
                    <div
                      key={st.key}
                      data-testid={`tc-track-header-${st.key}`}
                      style={{
                        height: `${rowHeightPx}px`,
                        boxShadow: `inset 3px 0 0 ${trackActive ? st.accent : '#334155'}`,
                      }}
                      className={`px-2 py-1 flex flex-col justify-between border-b border-[#202633] bg-[#10141c] shrink-0 ${
                        trackActive ? 'text-slate-100' : 'text-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: st.accent,
                              opacity: trackActive ? 1 : 0.3,
                              boxShadow: trackActive ? `0 0 6px ${st.accent}99` : 'none',
                            }}
                          />
                          <span className="truncate text-[10px] font-bold leading-tight">{st.label}</span>
                        </div>
                        <button
                          type="button"
                          data-testid={`tc-add-clip-${st.key}`}
                          onClick={() => handleAddStageTrackClip(st)}
                          title={`Add clip to ${st.label}`}
                          aria-label={`Add clip to ${st.label}`}
                          className="w-5 h-5 rounded bg-[#181d28] hover:bg-cyan-500/25 border border-[#2a3142] hover:border-cyan-400 text-slate-200 hover:text-cyan-300 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            data-testid={`tc-mute-${st.key}`}
                            onClick={() => toggleRowFlag('mutedRowKeys', st.key, st.trackId)}
                            title={`Mute ${st.label}`}
                            aria-pressed={isMuted}
                            aria-label={`Mute ${st.label}`}
                            className={`w-5 h-4.5 rounded text-[8.5px] font-mono-tabular font-bold border flex items-center justify-center cursor-pointer ${
                              isMuted
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-[#171c26] hover:bg-[#232a3a] border-[#293142] text-slate-300'
                            }`}
                          >
                            M
                          </button>
                          <button
                            type="button"
                            data-testid={`tc-solo-${st.key}`}
                            onClick={() => toggleRowFlag('soloRowKeys', st.key, st.trackId)}
                            title={`Solo ${st.label}`}
                            aria-pressed={isSolo}
                            aria-label={`Solo ${st.label}`}
                            className={`w-5 h-4.5 rounded text-[8.5px] font-mono-tabular font-bold border flex items-center justify-center cursor-pointer ${
                              isSolo
                                ? 'bg-amber-400 border-amber-300 text-slate-950'
                                : 'bg-[#171c26] hover:bg-[#232a3a] border-[#293142] text-slate-300'
                            }`}
                          >
                            S
                          </button>
                          <button
                            type="button"
                            data-testid={`tc-zone-toggle-${st.key}`}
                            onClick={() => toggleZoneKey(st.key)}
                            title={isZoneMuted ? `Enable Zone ${st.label}` : `Bypass Zone ${st.label}`}
                            aria-pressed={!isZoneMuted}
                            aria-label={`Toggle Zone ${st.label}`}
                            className={`w-5 h-4.5 rounded text-[8.5px] font-mono-tabular font-bold border flex items-center justify-center cursor-pointer ${
                              !isZoneMuted
                                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                                : 'bg-[#171c26] border-[#293142] text-slate-500'
                            }`}
                          >
                            Z
                          </button>
                          <button
                            type="button"
                            data-testid={`tc-lock-${st.key}`}
                            onClick={() => toggleRowFlag('lockedRowKeys', st.key, st.trackId)}
                            title={isLocked ? `Unlock ${st.label}` : `Lock ${st.label}`}
                            aria-pressed={isLocked}
                            aria-label={`Lock ${st.label}`}
                            className={`w-5 h-4.5 rounded border flex items-center justify-center cursor-pointer ${
                              isLocked
                                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                                : 'bg-[#171c26] hover:bg-[#232a3a] border-[#293142] text-slate-400'
                            }`}
                          >
                            {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5 opacity-60" />}
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          {st.blockType && sectionByBlockType.has(st.blockType) && (
                            <button
                              type="button"
                              data-testid={`tc-track-section-btn-${st.key}`}
                              onClick={() => {
                                const sec = sectionByBlockType.get(st.blockType!);
                                if (sec) handleSelectSection(sec);
                              }}
                              title={
                                language === 'ar'
                                  ? `تحديد كل أجهزة من نفس النوع (${sectionByBlockType.get(st.blockType)!.tracks.length})`
                                  : `Select all ${sectionByBlockType.get(st.blockType)!.tracks.length} identical units as a section`
                              }
                              className="px-1 h-4 rounded bg-violet-500/25 hover:bg-violet-500/50 border border-violet-400/40 text-[7.5px] font-mono-tabular font-bold text-violet-200 cursor-pointer"
                            >
                              ×{sectionByBlockType.get(st.blockType)!.tracks.length}
                            </button>
                          )}
                          <span className="text-[8px] font-mono-tabular text-slate-500">
                            {trackCues.length}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="flex-1 bg-[#0a0c11]/80" />
              </div>

              {/* Interactive Timeline Lanes */}
              <div ref={tracksAreaRef} className="relative flex-1 min-w-0 min-h-full flex flex-col bg-[#0a0c11]">
                {/* High-Resolution Audio Waveform + Timecode & Bars/Beats Ruler */}
                <div
                  data-testid="tc-waveform-ruler"
                  role="slider"
                  tabIndex={0}
                  aria-label="Timeline playhead position"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(playheadSec)}
                  onPointerDown={startRulerScrub}
                  className="sticky top-0 z-30 h-[76px] shrink-0 bg-[#11151e] border-b border-[#2a3142] cursor-ew-resize overflow-hidden touch-none"
                >
                  {/* Top Ruler Band: Timecode + Bars + Cue Flags */}
                  <div className="absolute inset-x-0 top-0 h-[28px] bg-[#151a25] border-b border-[#252c3b]">
                    {beatGrid.bars.map(({ sec, barNum }) => {
                      const showLabel = timelineZoom >= 1.5 || beatGrid.bars.length <= 12 || barNum % 2 === 1;
                      return (
                        <div
                          key={`bar-r-${barNum}`}
                          style={{ left: `${(sec / duration) * 100}%` }}
                          className="absolute top-0 bottom-0 border-l border-[#374157] pointer-events-none"
                        >
                          {showLabel && (
                            <div className={`${barNum === 1 ? 'pl-2' : 'pl-1'} pt-0.5 leading-none flex items-center gap-1 whitespace-nowrap`}>
                              <span className="text-[9px] font-mono-tabular font-bold text-slate-200">
                                {barNum}
                              </span>
                              <span className="text-[7.5px] font-mono-tabular text-slate-500">
                                {formatTimecode(sec).slice(0, 5)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Interactive Loop Brace Region & Draggable Handles */}
                    {(loopEnabled || hasCustomLoopBrace) && (
                      <div
                        data-testid="tc-loop-brace"
                        style={{
                          left: `${loopStartPct}%`,
                          width: `${Math.max(1, loopEndPct - loopStartPct)}%`,
                        }}
                        onPointerDown={(ev) => startLoopBraceGesture(ev, 'move')}
                        title={`Loop ${loopBounds.startSec.toFixed(1)}s – ${loopBounds.endSec.toFixed(1)}s (drag to move, drag edges to resize)`}
                        className="absolute top-0 h-[10px] z-[18] bg-emerald-500/35 border-x-2 border-emerald-400 cursor-grab active:cursor-grabbing flex items-center justify-between"
                      >
                        <div
                          data-testid="tc-loop-handle-start"
                          onPointerDown={(ev) => startLoopBraceGesture(ev, 'start')}
                          className="w-2.5 h-full -ml-1 bg-emerald-300 hover:bg-white cursor-ew-resize shrink-0"
                        />
                        <span className="text-[7px] font-mono-tabular font-bold text-emerald-100 leading-none pointer-events-none truncate px-0.5">
                          LOOP
                        </span>
                        <div
                          data-testid="tc-loop-handle-end"
                          onPointerDown={(ev) => startLoopBraceGesture(ev, 'end')}
                          className="w-2.5 h-full -mr-1 bg-emerald-300 hover:bg-white cursor-ew-resize shrink-0"
                        />
                      </div>
                    )}

                    {/* Cue Markers / Flags (Draggable + Editable) */}
                    {(show.markers ?? []).map((mk) => {
                      const isMkSelected = selectedMarkerId === mk.id;
                      return (
                        <div
                          key={mk.id}
                          data-testid={`tc-marker-${mk.id}`}
                          style={{
                            left: `${Math.max(0, Math.min(97, (mk.timeSec / duration) * 100))}%`,
                            borderColor: mk.color,
                            backgroundColor: '#0e131d',
                          }}
                          onPointerDown={(ev) => startMarkerDrag(ev, mk)}
                          onDoubleClick={(ev) => {
                            ev.stopPropagation();
                            openMarkerEditor(mk);
                          }}
                          title={`${mk.label} @ ${formatClock(mk.timeSec)} (Drag to move · Double-click to edit)`}
                          className="group/mk absolute bottom-0.5 z-20 h-3.5 px-1 rounded-xs border text-[8px] font-mono-tabular font-bold text-slate-100 flex items-center gap-0.5 cursor-grab active:cursor-grabbing hover:z-30"
                        >
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: mk.color }} />
                          <span className="whitespace-nowrap leading-none">{mk.label}</span>
                          <button
                            type="button"
                            onPointerDown={(ev) => ev.stopPropagation()}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              openMarkerEditor(mk);
                            }}
                            aria-label={`Edit marker ${mk.label}`}
                            className={`${isMkSelected ? 'inline-flex' : 'hidden group-hover/mk:inline-flex'} items-center justify-center text-cyan-300 hover:text-white ml-0.5 cursor-pointer`}
                          >
                            <Pencil className="w-2 h-2" />
                          </button>
                          <button
                            type="button"
                            onPointerDown={(ev) => ev.stopPropagation()}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedMarkerId(null);
                              handleDeleteMarker(mk.id);
                            }}
                            aria-label={`Delete marker ${mk.label}`}
                            className={`${isMkSelected ? 'inline-flex' : 'hidden group-hover/mk:inline-flex'} items-center justify-center text-rose-400 hover:text-rose-200 ml-0.5 cursor-pointer`}
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Beat sub-ticks across waveform */}
                  {beatGrid.beats.map((bt) => (
                    <div
                      key={`bt-wf-${bt}`}
                      style={{ left: `${(bt / duration) * 100}%` }}
                      className="absolute top-[28px] bottom-0 border-l border-[#222938]/75 pointer-events-none"
                    />
                  ))}
                  {beatGrid.bars.map(({ sec, barNum }) => (
                    <div
                      key={`bar-wf-${barNum}`}
                      style={{ left: `${(sec / duration) * 100}%` }}
                      className="absolute top-[28px] bottom-0 border-l border-[#344055]/85 pointer-events-none"
                    />
                  ))}

                  {/* Centerline */}
                  <div className="absolute inset-x-0 top-[52px] h-px bg-[#273042]/70 pointer-events-none" />

                  {/* High-Resolution Mirrored Audio Waveform Bars */}
                  <div className="absolute inset-x-0 top-[31px] bottom-[3px] flex items-center gap-[1px] px-0.5 pointer-events-none">
                    {bars.map((amp, idx) => {
                      const pct = (idx / bars.length) * 100;
                      const passed = pct <= playheadPct;
                      const hPct = Math.max(12, Math.round(amp * 100));
                      return (
                        <div
                          key={idx}
                          className="flex-1 rounded-full transition-colors"
                          style={{
                            height: `${hPct}%`,
                            backgroundColor: passed ? '#22d3ee' : 'rgba(56, 189, 248, 0.34)',
                            opacity: passed ? 0.95 : 0.72,
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Automation Curve Polyline Overlay */}
                  <svg
                    data-testid="tc-automation-curve"
                    aria-hidden="true"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-x-0 top-[28px] bottom-0 w-full h-[48px] pointer-events-none z-10 opacity-75"
                  >
                    <polyline
                      points={automationLinePoints}
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="1.8"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>

                  {/* Dimmed Outside-Loop Shaded Overlay */}
                  {(loopEnabled || hasCustomLoopBrace) && (
                    <>
                      {loopStartPct > 0.2 && (
                        <div
                          className="pointer-events-none absolute top-[28px] bottom-0 left-0 bg-black/45 z-[11]"
                          style={{ width: `${loopStartPct}%` }}
                        />
                      )}
                      {loopEndPct < 99.8 && (
                        <div
                          className="pointer-events-none absolute top-[28px] bottom-0 right-0 bg-black/45 z-[11]"
                          style={{ width: `${Math.max(0, 100 - loopEndPct)}%` }}
                        />
                      )}
                    </>
                  )}

                  {/* Sticky Ruler Playhead Diamond (always pinned during vertical scrolling) */}
                  <div
                    aria-hidden="true"
                    style={{ left: `${playheadPct}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 w-[2px] -ml-[1px] z-30 bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)]"
                  >
                    <div className="w-2.5 h-2.5 -ml-[4px] top-0 absolute bg-rose-500 border border-white/90 rotate-45 shadow-sm" />
                  </div>
                </div>

                {/* Fixture & Channel Track Lanes */}
                {displayTracks.map((st, rowIdx) => {
                  const trackCues = show.cues
                    .filter((c) =>
                      st.blockId
                        ? c.targetBlockId === st.blockId
                        : (!c.targetBlockId || !stageTrackByBlockId.has(c.targetBlockId)) &&
                          c.track === st.trackId
                    )
                    .sort((a, b) => a.timeSec - b.timeSec);
                  const laneEnds: number[] = [];
                  const placed = trackCues.map((cue) => {
                    const startPct = (cue.timeSec / duration) * 100;
                    const durPct = ((cue.durationSec ?? 2.5) / duration) * 100;
                    const widthPct = Math.max(0.8, durPct);
                    let lane = laneEnds.findIndex((end) => startPct >= end + 0.3);
                    if (lane === -1) lane = laneEnds.length;
                    const clampedLane = Math.min(5, lane);
                    laneEnds[clampedLane] = Math.max(
                      laneEnds[clampedLane] ?? 0,
                      startPct + widthPct
                    );
                    return { cue, startPct, widthPct, lane: clampedLane };
                  });
                  const laneCount = Math.max(1, Math.min(6, laneEnds.length));
                  const rowHeightPx = laneCount === 1 ? 52 : laneCount === 2 ? 70 : 12 + laneCount * 26;
                  const trackActive = isTrackRowActiveInShow(show, st.key, st.trackId);
                  const trackLocked = isTrackRowLockedInShow(show, st.key, st.trackId);
                  const isDropTarget =
                    dragGhost?.trackKey === st.key || hoverMoveTrackKey === st.key;

                  return (
                    <div
                      key={st.key}
                      ref={(el) => {
                        if (el) laneRefsMap.current.set(st.key, el);
                        else laneRefsMap.current.delete(st.key);
                      }}
                      data-testid={`tc-track-lane-${st.key}`}
                      onClick={handleScrub}
                      onDoubleClick={(ev) => {
                        if (trackLocked) return;
                        handleAddStageTrackClip(st, clientXToTime(ev.clientX, 1));
                      }}
                      style={{ height: `${rowHeightPx}px` }}
                      className={`relative shrink-0 border-b border-[#1f2532] cursor-pointer overflow-hidden transition-colors ${
                        isDropTarget
                          ? 'bg-cyan-950/35 ring-1 ring-inset ring-cyan-400/50'
                          : trackActive
                          ? rowIdx % 2 === 0
                            ? 'bg-[#0c0f16] hover:bg-[#111621]'
                            : 'bg-[#0a0d14] hover:bg-[#101520]'
                          : 'opacity-45 bg-[#07090e]'
                      }`}
                    >
                      {beatGrid.beats.map((bt) => (
                        <div
                          key={`b-${bt}`}
                          style={{ left: `${(bt / duration) * 100}%` }}
                          className="absolute top-0 bottom-0 border-l border-[#1c2230]/80 pointer-events-none"
                        />
                      ))}
                      {beatGrid.bars.map(({ sec, barNum }) => (
                        <div
                          key={`bar-${barNum}`}
                          style={{ left: `${(sec / duration) * 100}%` }}
                          className="absolute top-0 bottom-0 border-l border-[#2a3345]/85 pointer-events-none"
                        />
                      ))}
                      {(show.markers ?? []).map((mk) => (
                        <div
                          key={`ml-${mk.id}`}
                          style={{ left: `${(mk.timeSec / duration) * 100}%`, borderColor: `${mk.color}55` }}
                          className="absolute top-0 bottom-0 border-l border-dashed pointer-events-none"
                        />
                      ))}

                      {placed.length === 0 && !isDropTarget && (
                        <div className="absolute inset-0 flex items-center pl-3 pointer-events-none">
                          <span className="text-[9.5px] text-slate-500">
                            {ui.emptyTrackHint}
                          </span>
                        </div>
                      )}

                      {/* Real-Time Magnetic Snapping Drag Ghost Preview */}
                      {isDropTarget && dragGhost && (
                        <div
                          data-testid="tc-drag-ghost"
                          style={{
                            left: `${Math.max(0, Math.min(97, (dragGhost.startSec / duration) * 100))}%`,
                            width: `${Math.max(3, Math.min(100, (dragGhost.item.defaultDurationSec / duration) * 100))}%`,
                            borderColor: dragGhost.item.color,
                            backgroundColor: `${dragGhost.item.color}30`,
                            boxShadow: `0 0 16px ${dragGhost.item.color}66`,
                          }}
                          className="pointer-events-none absolute top-1.5 bottom-1.5 z-30 rounded-[5px] border-2 border-dashed flex items-center px-1.5 overflow-hidden"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 100 24"
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full opacity-45"
                          >
                            <polyline
                              points={getCueEnvelopeSvgPaths(dragGhost.item.envelope).line}
                              fill="none"
                              stroke={dragGhost.item.color}
                              strokeWidth="2"
                            />
                          </svg>
                          <span className="relative z-10 text-[9.5px] font-bold text-white truncate drop-shadow">
                            {dragGhost.item.title} · {dragGhost.startSec.toFixed(2)}s
                          </span>
                        </div>
                      )}

                      {/* Placed Cue Blocks with Internal Envelope Mini-Previews */}
                      {placed.map(({ cue, startPct, widthPct, lane }) => {
                        const leftPct = Math.max(0, Math.min(99.2, startPct));
                        const clampedW = Math.min(100 - leftPct, widthPct);
                        const isSel = selectedCueIdSet.has(cue.id);
                        const cueDur = Math.max(MIN_CUE_DURATION_SEC, cue.durationSec ?? 2.5);
                        const isUnderPlayhead =
                          playheadSec >= cue.timeSec - 0.02 && playheadSec < cue.timeSec + cueDur;
                        const topPx = laneCount === 1 ? 6 : 4 + lane * 26;
                        const chipH = laneCount === 1 ? 'h-[40px]' : laneCount === 2 ? 'h-[28px]' : 'h-[24px]';
                        const fadePct =
                          cue.fadeSec && cue.fadeSec > 0
                            ? Math.min(50, Math.max(6, Math.round((cue.fadeSec / cueDur) * 100)))
                            : 0;
                        const fadeOutPct =
                          cue.fadeOutSec && cue.fadeOutSec > 0
                            ? Math.min(50, Math.max(6, Math.round((cue.fadeOutSec / cueDur) * 100)))
                            : 0;
                        const showClipText = clampedW >= 2.2;
                        const envPaths = getCueEnvelopeSvgPaths(inferCueEnvelope(cue));

                        return (
                          <div
                            key={cue.id}
                            role="button"
                            tabIndex={0}
                            data-testid={`timeline-clip-${cue.id}`}
                            onPointerDown={(ev) => startClipGesture(ev, cue, 'move')}
                            onContextMenu={(ev) => {
                              ev.preventDefault();
                              ev.stopPropagation();
                              const r = ev.currentTarget.getBoundingClientRect();
                              setSelectedCueIds([cue.id]);
                              setLongPressMenu({
                                cueId: cue.id,
                                rect: { left: r.left, top: r.top, width: r.width, height: r.height },
                              });
                            }}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              if (suppressNextClickRef.current) {
                                suppressNextClickRef.current = false;
                                didDragClipRef.current = false;
                                return;
                              }
                              if (didDragClipRef.current) return;
                              const additive = multiSelectMode || ev.shiftKey || ev.ctrlKey || ev.metaKey;
                              handleToggleSelectCue(cue.id, additive);
                              onSeek(cue.timeSec);
                              if (!additive && autoPreview && onPreviewPatch) {
                                const patch = resolveEffectiveConsolePatchForCue(cue);
                                if (Object.keys(patch).length > 0 || cue.ledUseMedia !== undefined) {
                                  onPreviewPatch(patch, cue.ledUseMedia);
                                }
                              }
                            }}
                            onDoubleClick={(ev) => {
                              ev.stopPropagation();
                              openInspectorForCue(cue);
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === 'Enter' || ev.key === ' ') {
                                ev.preventDefault();
                                ev.stopPropagation();
                                handleToggleSelectCue(cue.id, multiSelectMode || ev.shiftKey);
                                onSeek(cue.timeSec);
                              }
                            }}
                            title={`${cue.label} (${formatClock(cue.timeSec)} · ${formatCueDurationCompact(cueDur)} · Hold for quick actions)`}
                            style={{
                              left: `${leftPct}%`,
                              width: `${clampedW}%`,
                              minWidth: '14px',
                              top: `${topPx}px`,
                              borderColor: cue.color,
                              backgroundColor: isSel ? `${cue.color}42` : `${cue.color}22`,
                              color: '#f8fafc',
                              boxShadow: isSel
                                ? `0 0 0 1px #ffffff, 0 0 12px ${cue.color}55, inset 3px 0 0 ${cue.color}`
                                : isUnderPlayhead
                                ? `0 0 14px ${cue.color}70, inset 3px 0 0 ${cue.color}`
                                : `inset 3px 0 0 ${cue.color}`,
                            }}
                            className={`group absolute ${chipH} ${showClipText ? 'px-1.5' : 'px-0.5'} rounded-[5px] border text-[9.5px] leading-none font-bold whitespace-nowrap overflow-hidden touch-none select-none transition-shadow flex flex-col justify-between py-1 ${
                              trackLocked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
                            } ${
                              isSel
                                ? 'z-20 ring-1 ring-white'
                                : isUnderPlayhead
                                ? 'z-[15]'
                                : 'z-10 hover:z-20'
                            }`}
                          >
                            {/* Subtle Internal Intensity Envelope Mini-Preview */}
                            {clampedW >= 2.8 && (
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 100 24"
                                preserveAspectRatio="none"
                                className="absolute inset-x-0 bottom-0 h-[58%] w-full pointer-events-none opacity-45"
                              >
                                <polygon points={envPaths.fill} fill={cue.color} fillOpacity="0.28" />
                                <polyline
                                  points={envPaths.line}
                                  fill="none"
                                  stroke={cue.color}
                                  strokeWidth="1.6"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            )}

                            {/* Mini MIDI/Pattern Event Bars (for wide clips) */}
                            {clampedW >= 4 && (
                              <div className="pointer-events-none absolute inset-x-1 bottom-1 h-[38%] opacity-35">
                                {buildMiniClipEvents(cue, show.bpm).map((me, mIdx) => (
                                  <span
                                    key={mIdx}
                                    className="absolute h-[3px] rounded-full bg-white"
                                    style={{
                                      left: `${me.xPct}%`,
                                      width: `${me.wPct}%`,
                                      top: `${me.yPct}%`,
                                    }}
                                  />
                                ))}
                              </div>
                            )}

                            {/* Visual Fade-In Ramp SVG Overlay */}
                            {fadePct > 0 && showClipText && (
                              <svg
                                aria-hidden="true"
                                preserveAspectRatio="none"
                                viewBox="0 0 100 100"
                                style={{ width: `${fadePct}%` }}
                                className="absolute left-0 top-0 bottom-0 h-full pointer-events-none opacity-25"
                              >
                                <polygon points="0,0 100,0 0,100" fill="#ffffff" />
                                <line x1="0" y1="100" x2="100" y2="0" stroke="rgba(255,255,255,0.65)" strokeWidth="4" />
                              </svg>
                            )}

                            {/* Visual Fade-Out Ramp SVG Overlay */}
                            {fadeOutPct > 0 && showClipText && (
                              <svg
                                aria-hidden="true"
                                preserveAspectRatio="none"
                                viewBox="0 0 100 100"
                                style={{ width: `${fadeOutPct}%` }}
                                className="absolute right-0 top-0 bottom-0 h-full pointer-events-none opacity-25"
                              >
                                <polygon points="0,0 100,0 100,100" fill="#ffffff" />
                                <line x1="0" y1="0" x2="100" y2="100" stroke="rgba(255,255,255,0.65)" strokeWidth="4" />
                              </svg>
                            )}

                            {/* Left Edge Trim Handle (wide touch-friendly target) */}
                            {!trackLocked && clampedW >= 2.2 && (
                              <span
                                onPointerDown={(ev) => startClipGesture(ev, cue, 'trim-left')}
                                onClick={(ev) => ev.stopPropagation()}
                                title="Trim Start"
                                className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize touch-none hover:bg-white/30 z-10 flex items-center justify-start pl-[2px]"
                              >
                                {isSel && <span className="w-[2px] h-3.5 rounded-full bg-white/80 pointer-events-none" />}
                              </span>
                            )}

                            {showClipText && (
                              <div className="relative z-[2] flex items-center justify-between gap-1 min-w-0 pointer-events-none">
                                <span className="truncate text-[9.5px] font-bold text-slate-50 drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]">
                                  {cue.label}
                                </span>
                                {clampedW >= 11 && (
                                  <span className="hidden sm:inline-flex text-[7.5px] font-mono-tabular px-1 py-0.5 rounded bg-black/50 text-slate-200 border border-white/15 shrink-0 leading-none">
                                    {formatCueDurationCompact(cueDur)}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Right Edge Trim Handle (wide touch-friendly target) */}
                            {!trackLocked && clampedW >= 2.2 && (
                              <span
                                onPointerDown={(ev) => startClipGesture(ev, cue, 'trim-right')}
                                onClick={(ev) => ev.stopPropagation()}
                                title="Trim Duration (down to 0.1s)"
                                className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize touch-none hover:bg-white/30 z-10 flex items-center justify-end pr-[2px]"
                              >
                                {isSel && <span className="w-[2px] h-3.5 rounded-full bg-white/80 pointer-events-none" />}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}

                {/* Continuation Beat Grid */}
                <div
                  onClick={handleScrub}
                  className="relative flex-1 min-h-[120px] bg-[#080a0f]/90 cursor-pointer overflow-hidden"
                >
                  {beatGrid.beats.map((bt) => (
                    <div
                      key={`ext-b-${bt}`}
                      style={{ left: `${(bt / duration) * 100}%` }}
                      className="absolute top-0 bottom-0 border-l border-[#181d29]/65 pointer-events-none"
                    />
                  ))}
                  {beatGrid.bars.map(({ sec, barNum }) => (
                    <div
                      key={`ext-bar-${barNum}`}
                      style={{ left: `${(sec / duration) * 100}%` }}
                      className="absolute top-0 bottom-0 border-l border-[#252e40]/60 pointer-events-none"
                    />
                  ))}
                </div>

                {/* Full-Height Playhead Needle (spans entire scrollable track stack) */}
                <div
                  data-testid="timeline-playhead-needle"
                  style={{ left: `${playheadPct}%` }}
                  className={`pointer-events-none absolute top-0 bottom-0 w-[2px] -ml-[1px] z-[38] ${
                    isRecording
                      ? 'bg-rose-500 shadow-[0_0_14px_rgba(244,63,94,0.95)]'
                      : 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.85)]'
                  }`}
                >
                  <div className="w-2.5 h-2.5 -ml-[4px] top-0 absolute bg-rose-500 border border-white/90 rotate-45 shadow-sm" />
                </div>
              </div>
            </div>
          </div>

          {/* Cue Sheet Table View */}
          <div
            className={`flex-1 min-h-0 overflow-auto console-scroll bg-[#0a0c11] ${
              viewMode === 'cuesheet' ? 'flex flex-col' : 'hidden'
            }`}
          >
            {show.cues.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500 gap-2">
                <Table2 className="w-6 h-6 text-cyan-500/70" />
                <p>{ui.emptyCueSheet}</p>
              </div>
            ) : (() => {
              const q = cueSheetQuery.trim().toLowerCase();
              const filteredCues = sortTimelineCues(show.cues).filter((cue) => {
                if (cueSheetTrackFilter !== 'all') {
                  const rowKey = cue.targetBlockId ?? `zone:${cue.track}`;
                  if (rowKey !== cueSheetTrackFilter && cue.track !== cueSheetTrackFilter) return false;
                }
                if (q && !cue.label.toLowerCase().includes(q) && !cue.action.toLowerCase().includes(q)) {
                  return false;
                }
                return true;
              });
              return (
                <>
                  {/* Cue Sheet Search & Track Filter Bar */}
                  <div className="px-2.5 py-2 bg-[#10141c] border-b border-[#252b38] flex flex-wrap items-center gap-2 shrink-0">
                    <div className="relative flex-1 min-w-[150px] max-w-[280px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        data-testid="tc-cuesheet-search"
                        value={cueSheetQuery}
                        onChange={(e) => setCueSheetQuery(e.target.value)}
                        placeholder={language === 'ar' ? 'بحث في الكيوز...' : 'Search cues...'}
                        aria-label="Search cues"
                        className="w-full h-7 pl-7 pr-2 rounded bg-[#07090d] border border-[#2a3142] text-[10.5px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                      />
                    </div>
                    <select
                      data-testid="tc-cuesheet-track-filter"
                      value={cueSheetTrackFilter}
                      onChange={(e) => setCueSheetTrackFilter(e.target.value)}
                      aria-label="Filter by track"
                      className="h-7 px-2 rounded bg-[#07090d] border border-[#2a3142] text-[10.5px] font-semibold text-slate-200 outline-none focus:border-cyan-400 cursor-pointer"
                    >
                      <option value="all">{language === 'ar' ? 'كل المسارات' : 'All Tracks'} ({show.cues.length})</option>
                      {displayTracks.map((tr) => (
                        <option key={tr.key} value={tr.key}>{tr.label}</option>
                      ))}
                    </select>
                    <span className="text-[10px] font-mono-tabular text-slate-400 ml-auto">
                      {filteredCues.length} / {show.cues.length}
                    </span>
                  </div>

                  <table className="w-full text-left border-collapse text-[10.5px] sm:text-[11px]">
                    <thead className="sticky top-0 z-10 bg-[#121620] border-b border-[#252b38] text-[9px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="py-2 px-2 w-7">
                          <input
                            type="checkbox"
                            aria-label="Select all cues"
                            checked={filteredCues.length > 0 && filteredCues.every((c) => selectedCueIdSet.has(c.id))}
                            onChange={(e) =>
                              setSelectedCueIds(e.target.checked ? filteredCues.map((c) => c.id) : [])
                            }
                            className="accent-cyan-400 cursor-pointer"
                          />
                        </th>
                        <th className="py-2 px-2 font-mono-tabular">#</th>
                        <th className="py-2 px-2">{ui.colTime}</th>
                        <th className="py-2 px-2 hidden sm:table-cell">{ui.colTrack}</th>
                        <th className="py-2 px-2">{ui.colName}</th>
                        <th className="py-2 px-2 font-mono-tabular">{ui.colDur}</th>
                        <th className="py-2 px-2 font-mono-tabular hidden sm:table-cell">Fade In</th>
                        <th className="py-2 px-2 font-mono-tabular hidden md:table-cell">Fade Out</th>
                        <th className="py-2 px-2 text-right">{ui.colActions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c2230]">
                      {filteredCues.map((cue, idx) => {
                        const isSel = selectedCueIdSet.has(cue.id);
                        const unitMeta = cue.targetBlockId ? stageTrackByBlockId.get(cue.targetBlockId) : undefined;
                        const trackMeta = displayTracks.find((t) =>
                          cue.targetBlockId && stageTrackByBlockId.has(cue.targetBlockId)
                            ? t.blockId === cue.targetBlockId
                            : !t.blockId && t.trackId === cue.track
                        );
                        const trackNameText = unitMeta?.label ?? trackMeta?.label ?? cue.track;
                        const cueLocked = isCueLockedInShow(show, cue);
                        const cueActive = isCueRowActiveInShow(show, cue);
                        return (
                          <tr
                            key={cue.id}
                            onClick={(ev) => {
                              const additive = multiSelectMode || ev.shiftKey || ev.ctrlKey || ev.metaKey;
                              handleToggleSelectCue(cue.id, additive);
                              onSeek(cue.timeSec);
                            }}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-cyan-950/60 text-white' : 'hover:bg-[#141923] text-slate-200'
                            } ${!cueActive ? 'opacity-45' : ''}`}
                          >
                            <td className="py-1.5 px-2" onClick={(ev) => ev.stopPropagation()}>
                              <input
                                type="checkbox"
                                aria-label={`Select ${cue.label}`}
                                checked={isSel}
                                onChange={() => handleToggleSelectCue(cue.id, true)}
                                className="accent-cyan-400 cursor-pointer"
                              />
                            </td>
                            <td className="py-1.5 px-2 font-mono-tabular text-slate-500">{idx + 1}</td>
                            <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap" dir="ltr" onClick={(ev) => ev.stopPropagation()}>
                              <input
                                type="number"
                                min={0}
                                max={duration}
                                step={0.1}
                                disabled={cueLocked}
                                value={Number(cue.timeSec.toFixed(2))}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(duration, Number(e.target.value) || 0));
                                  updateCue(cue.id, (prev) => ({ ...prev, timeSec: Math.round(v * 100) / 100 }), undefined, true);
                                }}
                                aria-label={`Start time for ${cue.label}`}
                                className="w-16 h-6 px-1 rounded bg-[#07090d] border border-[#2a3142] text-cyan-300 font-semibold text-[10px] outline-none focus:border-cyan-400 disabled:opacity-45 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap hidden sm:table-cell">
                              <span className="inline-flex items-center gap-1 text-[10px]">
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: trackMeta?.accent ?? cue.color }} />
                                <span>{trackNameText}</span>
                                {cueLocked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 font-bold" onClick={(ev) => ev.stopPropagation()}>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: cue.color }} />
                                <input
                                  type="text"
                                  maxLength={32}
                                  disabled={cueLocked}
                                  value={cue.label}
                                  onChange={(e) =>
                                    updateCue(cue.id, (prev) => ({ ...prev, label: e.target.value.slice(0, 32) }), undefined, true)
                                  }
                                  aria-label={`Label for cue ${idx + 1}`}
                                  className="w-28 sm:w-36 h-6 px-1.5 rounded bg-transparent hover:bg-[#07090d] focus:bg-[#07090d] border border-transparent focus:border-cyan-400 text-[10.5px] font-bold text-slate-100 outline-none disabled:opacity-60"
                                />
                              </span>
                            </td>
                            <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap" dir="ltr" onClick={(ev) => ev.stopPropagation()}>
                              <input
                                type="number"
                                min={MIN_CUE_DURATION_SEC}
                                max={MAX_SHOW_DURATION_SEC}
                                step={0.1}
                                disabled={cueLocked}
                                value={Number((cue.durationSec ?? 2.5).toFixed(2))}
                                onChange={(e) => {
                                  const v = clampCueDurationSec(Number(e.target.value) || 0.1);
                                  applyClipDurationSec(cue.id, v, true);
                                }}
                                aria-label={`Duration for ${cue.label}`}
                                className="w-14 h-6 px-1 rounded bg-[#07090d] border border-[#2a3142] text-amber-300 font-semibold text-[10px] outline-none focus:border-amber-400 disabled:opacity-45 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="py-1.5 px-2 font-mono-tabular hidden sm:table-cell whitespace-nowrap" dir="ltr" onClick={(ev) => ev.stopPropagation()}>
                              <input
                                type="number"
                                min={0}
                                max={10}
                                step={0.1}
                                disabled={cueLocked}
                                value={Number((cue.fadeSec ?? 0).toFixed(1))}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                                  updateCue(cue.id, (prev) => ({ ...prev, fadeSec: Math.round(v * 10) / 10 }), undefined, true);
                                }}
                                aria-label={`Fade In for ${cue.label}`}
                                className="w-12 h-6 px-1 rounded bg-[#07090d] border border-[#2a3142] text-cyan-200 text-[10px] outline-none focus:border-cyan-400 disabled:opacity-45 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="py-1.5 px-2 font-mono-tabular hidden md:table-cell whitespace-nowrap" dir="ltr" onClick={(ev) => ev.stopPropagation()}>
                              <input
                                type="number"
                                min={0}
                                max={10}
                                step={0.1}
                                disabled={cueLocked}
                                value={Number((cue.fadeOutSec ?? 0).toFixed(1))}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                                  updateCue(cue.id, (prev) => ({ ...prev, fadeOutSec: Math.round(v * 10) / 10 }), undefined, true);
                                }}
                                aria-label={`Fade Out for ${cue.label}`}
                                className="w-12 h-6 px-1 rounded bg-[#07090d] border border-[#2a3142] text-fuchsia-200 text-[10px] outline-none focus:border-fuchsia-400 disabled:opacity-45 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setSelectedCueId(cue.id);
                                    onSeek(cue.timeSec);
                                    onFireCueNow(cue);
                                  }}
                                  className="px-2 py-0.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-bold cursor-pointer"
                                >
                                  {ui.goBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    openInspectorForCue(cue);
                                  }}
                                  aria-label={ui.inspectorTab}
                                  className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold cursor-pointer"
                                >
                                  <Sliders className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    handleDeleteCue(cue.id);
                                  }}
                                  disabled={cueLocked}
                                  aria-label={ui.deleteBtn}
                                  className="p-1 rounded bg-rose-950/60 hover:bg-rose-900/70 disabled:opacity-25 text-rose-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              );
            })()}
          </div>
        </div>

        {/* COLLAPSIBLE DRAG-AND-DROP CUE PALETTE DOCK */}
        <TimecodeCuePalette
          language={language}
          orientation={orientationMode}
          collapsed={paletteCollapsed}
          onToggleCollapse={() => setPaletteCollapsed((v) => !v)}
          onQuickAddItem={handlePaletteQuickAdd}
          onStartDragItem={handlePaletteDragStart}
        />

        {/* SLIDE-IN CLIP EFFECT INSPECTOR DRAWER */}
        {inspectorOpen && (
          <aside
            data-testid="tc-inspector-drawer"
            aria-label="Clip Effect Inspector"
            className="absolute inset-y-0 right-0 z-[90] w-full sm:w-[390px] bg-[#10141d] border-l border-[#2a3142] shadow-[-16px_0_48px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden text-slate-100"
          >
            <div className="px-3 py-2 bg-[#141925] border-b border-[#252b38] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-display text-[11px] font-bold uppercase tracking-wider text-slate-100 truncate">
                  {selectedCuesList.length > 1
                    ? `${ui.batchEditorTitle} (${selectedCuesList.length})`
                    : selectedCue
                    ? `FX · ${selectedCue.label}`
                    : ui.inspectorTab}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-1 text-[9.5px] text-slate-300 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPreview}
                    onChange={(e) => setAutoPreview(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>{ui.autoPreview}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setInspectorOpen(false)}
                  aria-label="Close Effect Inspector"
                  className="w-7 h-7 rounded bg-[#1c2230] hover:bg-[#273044] border border-[#2f384c] text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto console-scroll p-2.5">
              {selectedCue && selectedTrackLocked && (
                <div className="mb-2 px-2.5 py-1.5 rounded bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[10.5px] font-semibold flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>{ui.trackLockedBanner}</span>
                </div>
              )}

              {selectedCuesList.length > 1 ? (
                renderBatchInspectorControls()
              ) : selectedCue ? (
                <div className={selectedTrackLocked ? 'opacity-65 pointer-events-none' : ''}>
                  {renderInspectorControls(selectedCue)}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 gap-2 text-slate-400">
                  <Sliders className="w-6 h-6 text-cyan-400/70" />
                  <p className="text-xs leading-relaxed">
                    Select any cue block or hold it on the timeline to inspect and customize laser geometry, strobe rate, colors, and DMX parameters.
                  </p>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Floating Live Readout Chip during Clip Move / Trim */}
      {dragTimeHud && (
        <div
          style={{
            left: `${Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1200) - 160, dragTimeHud.x - 42))}px`,
            top: `${Math.max(8, dragTimeHud.y - 44)}px`,
          }}
          className="fixed z-[135] pointer-events-none px-2 py-0.5 rounded bg-[#0c1018]/95 border border-cyan-400/70 shadow-[0_6px_18px_rgba(0,0,0,0.65)] font-mono-tabular text-[10px] font-bold text-cyan-200 whitespace-nowrap"
        >
          {dragTimeHud.label}
        </div>
      )}

      {/* Floating Pointer Chip during Drag-and-Drop from Cue Palette */}
      {dragGhost && (
        <div
          style={{
            left: `${Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1200) - 210, dragGhost.pointerX - 18))}px`,
            top: `${Math.max(8, dragGhost.pointerY - 56)}px`,
            borderColor: dragGhost.item.color,
          }}
          className="fixed z-[130] pointer-events-none px-2 py-1 rounded bg-[#141822]/95 border shadow-[0_8px_24px_rgba(0,0,0,0.6)] flex items-center gap-1.5 text-[10px] font-bold text-slate-100 whitespace-nowrap"
        >
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dragGhost.item.color }} />
          <span>{dragGhost.item.title}</span>
          {dragGhost.trackLabel && (
            <span className="text-cyan-300 font-mono-tabular">
              → {dragGhost.trackLabel} @ {dragGhost.startSec.toFixed(2)}s
            </span>
          )}
        </div>
      )}

      {/* Long-Press / Hold Contextual Action Overlay */}
      {longPressMenu && longPressMenuCue && (
        <TimecodeLongPressMenu
          cue={longPressMenuCue}
          anchorRect={longPressMenu.rect}
          language={language}
          canSplit={Boolean(splitTimelineCueAtPlayhead(longPressMenuCue, playheadSec))}
          isLocked={isCueLockedInShow(show, longPressMenuCue)}
          onOpenDuration={(cue) => {
            setLongPressMenu(null);
            openDurationModalForCue(cue);
          }}
          onOpenInspector={(cue) => {
            setLongPressMenu(null);
            openInspectorForCue(cue);
          }}
          onCopy={(cue) => {
            setSelectedCueIds([cue.id]);
            setClipboardCues([cue]);
            setLongPressMenu(null);
          }}
          onDuplicate={(cue) => {
            const { show: dupShow, createdIds } = duplicateOrPasteTimelineCues(
              show,
              [cue],
              Math.min(duration, cue.timeSec + Math.max(MIN_CUE_DURATION_SEC, cue.durationSec ?? 2.5))
            );
            if (createdIds.length > 0) {
              commitShow(dupShow);
              setSelectedCueIds(createdIds);
            }
            setLongPressMenu(null);
          }}
          onSplit={(cue) => {
            const split = splitTimelineCueAtPlayhead(cue, playheadSec);
            if (split) {
              const [left, right] = split;
              commitShow({
                ...show,
                cues: sortTimelineCues([...show.cues.filter((c) => c.id !== cue.id), left, right]),
              });
              setSelectedCueId(right.id);
            }
            setLongPressMenu(null);
          }}
          onDelete={(cue) => {
            handleDeleteCue(cue.id);
            setLongPressMenu(null);
          }}
          onClose={() => setLongPressMenu(null)}
        />
      )}

      {/* Dark-Charcoal Clip Duration Precision Modal (Seconds / Milliseconds / Beats) */}
      {durationModalCue && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setDurationModalCueId(null)}
        >
          <div
            data-testid="clip-duration-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Clip Duration Settings"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-[#121620] border border-[#2d3548] shadow-[0_24px_60px_rgba(0,0,0,0.75)] p-4 text-slate-100 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#252c3b]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xs font-bold uppercase tracking-wider text-slate-100 truncate">
                    Duration / Timing
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    {durationModalCue.label} · @ {formatClock(durationModalCue.timeSec)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDurationModalCueId(null)}
                aria-label="Close Duration Modal"
                className="w-7 h-7 rounded bg-[#1b2130] hover:bg-[#273044] text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Unit Switcher: Seconds / Milliseconds / Beats */}
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#090b10] border border-[#252c3b]">
              {([
                { id: 'sec', label: 'Seconds' },
                { id: 'ms', label: 'Milliseconds' },
                { id: 'beats', label: 'Beats' },
              ] as const).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  data-testid={`duration-unit-${u.id}`}
                  onClick={() => setDurationUnit(u.id)}
                  className={`py-1.5 rounded text-[10.5px] font-bold cursor-pointer transition-colors ${
                    durationUnit === u.id
                      ? 'bg-cyan-400 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>

            {/* Numeric Input + Step Controls */}
            <div className="p-3 rounded-lg bg-[#0b0e15] border border-[#252c3b] space-y-2" dir="ltr">
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                <span>
                  {durationUnit === 'ms' ? 'Duration (ms)' : durationUnit === 'beats' ? `Duration (beats @ ${Math.round(show.bpm)} BPM)` : 'Duration (sec)'}
                </span>
                <span className="font-mono-tabular text-cyan-300">
                  {formatDurationByUnit(durationDraftTotalSec, show.bpm, durationUnit)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const step = durationUnit === 'ms' ? 100 : durationUnit === 'beats' ? 0.5 : 0.25;
                    setDurationDraftFromSec(durationUnitToSec(Math.max(0, durationDisplayVal - step), show.bpm, durationUnit));
                  }}
                  className="w-9 h-9 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] font-bold text-slate-200 cursor-pointer"
                >
                  −
                </button>
                <input
                  type="number"
                  data-testid="duration-modal-input"
                  step={durationUnit === 'ms' ? 50 : durationUnit === 'beats' ? 0.25 : 0.1}
                  min={durationUnit === 'ms' ? 100 : durationUnit === 'beats' ? 0.25 : 0.1}
                  value={durationDisplayVal}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isFinite(parsed) || parsed <= 0) return;
                    setDurationDraftFromSec(durationUnitToSec(parsed, show.bpm, durationUnit));
                  }}
                  className="flex-1 h-9 px-2 text-center rounded bg-[#07090d] border border-[#2f384c] font-mono-tabular text-base font-bold text-cyan-300 outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    const step = durationUnit === 'ms' ? 100 : durationUnit === 'beats' ? 0.5 : 0.25;
                    setDurationDraftFromSec(durationUnitToSec(durationDisplayVal + step, show.bpm, durationUnit));
                  }}
                  className="w-9 h-9 rounded bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] font-bold text-slate-200 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            {/* Quick Presets */}
            <div>
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Quick Presets
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(durationUnit === 'beats'
                  ? [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256]
                  : durationUnit === 'ms'
                  ? [100, 250, 500, 750, 1000, 1500, 2000, 4000, 8000, 16000]
                  : [0.2, 0.5, 1, 2, 4, 8, 15, 30, 60, 120]
                ).map((val) => {
                  const targetSec = durationUnitToSec(val, show.bpm, durationUnit);
                  const active = Math.abs(durationDraftTotalSec - targetSec) < 0.04;
                  const lbl =
                    durationUnit === 'beats'
                      ? `${val}b`
                      : durationUnit === 'ms'
                      ? val >= 1000
                        ? `${val / 1000}s`
                        : `${val}ms`
                      : formatCueDurationCompact(val);
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDurationDraftFromSec(targetSec)}
                      className={`py-1 rounded border text-[9.5px] font-mono-tabular font-bold cursor-pointer ${
                        active
                          ? 'bg-cyan-400 border-cyan-300 text-slate-950'
                          : 'bg-[#171c27] border-[#293142] text-slate-300 hover:bg-[#222938]'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Start (In / Entrée) & End (Out / Sortie) Inputs */}
            <div className="grid grid-cols-2 gap-1.5" dir="ltr">
              <label className="p-2 rounded-lg bg-[#0b0e15] border border-[#252c3b] flex flex-col gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-400">
                  Start / Entrée (s)
                </span>
                <input
                  type="number"
                  data-testid="duration-modal-start-input"
                  step={0.1}
                  min={0}
                  max={Math.max(0, duration - MIN_CUE_DURATION_SEC)}
                  value={Math.round(durationDraftStartSec * 100) / 100}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setDurationDraftStartSec(Math.max(0, Math.min(duration - MIN_CUE_DURATION_SEC, Math.round(v * 100) / 100)));
                  }}
                  className="w-full h-8 px-2 text-center rounded bg-[#07090d] border border-[#2f384c] font-mono-tabular text-xs font-bold text-emerald-300 outline-none focus:border-emerald-400"
                />
              </label>
              <label className="p-2 rounded-lg bg-[#0b0e15] border border-[#252c3b] flex flex-col gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider text-rose-400">
                  End / Sortie (s)
                </span>
                <input
                  type="number"
                  data-testid="duration-modal-end-input"
                  step={0.1}
                  min={Math.round((durationDraftStartSec + MIN_CUE_DURATION_SEC) * 100) / 100}
                  value={Math.round((durationDraftStartSec + durationDraftTotalSec) * 100) / 100}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v)) return;
                    const nextDur = Math.max(MIN_CUE_DURATION_SEC, v - durationDraftStartSec);
                    setDurationDraftFromSec(nextDur);
                  }}
                  className="w-full h-8 px-2 text-center rounded bg-[#07090d] border border-[#2f384c] font-mono-tabular text-xs font-bold text-rose-300 outline-none focus:border-rose-400"
                />
              </label>
            </div>

            {/* Fade In (Entrée) & Fade Out (Sortie) */}
            <div className="grid grid-cols-2 gap-1.5" dir="ltr">
              <label className="p-2 rounded-lg bg-[#0b0e15] border border-[#252c3b] flex flex-col gap-1">
                <div className="flex justify-between text-[9px] font-bold uppercase tracking-wider text-sky-400">
                  <span>Fade In</span>
                  <span className="font-mono-tabular">{durationDraftFadeInSec.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  data-testid="duration-modal-fadein"
                  min={0}
                  max={Math.max(0.5, Math.min(10, durationDraftTotalSec))}
                  step={0.1}
                  value={Math.min(durationDraftFadeInSec, Math.max(0.5, Math.min(10, durationDraftTotalSec)))}
                  onChange={(e) => setDurationDraftFadeInSec(Number(e.target.value))}
                  className="w-full h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
              <label className="p-2 rounded-lg bg-[#0b0e15] border border-[#252c3b] flex flex-col gap-1">
                <div className="flex justify-between text-[9px] font-bold uppercase tracking-wider text-fuchsia-400">
                  <span>Fade Out</span>
                  <span className="font-mono-tabular">{durationDraftFadeOutSec.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  data-testid="duration-modal-fadeout"
                  min={0}
                  max={Math.max(0.5, Math.min(10, durationDraftTotalSec))}
                  step={0.1}
                  value={Math.min(durationDraftFadeOutSec, Math.max(0.5, Math.min(10, durationDraftTotalSec)))}
                  onChange={(e) => setDurationDraftFadeOutSec(Number(e.target.value))}
                  className="w-full h-1.5 accent-fuchsia-400 cursor-pointer"
                />
              </label>
            </div>

            {/* Live Cross-Unit Readout */}
            <div className="px-2.5 py-2 rounded-lg bg-[#0b0e15] border border-[#252c3b] flex items-center justify-between text-[10.5px] font-mono-tabular">
              <span className="text-slate-400">{formatDurationByUnit(durationDraftTotalSec, show.bpm, 'sec')}</span>
              <span className="text-cyan-300 font-bold">{formatDurationByUnit(durationDraftTotalSec, show.bpm, 'ms')}</span>
              <span className="text-amber-300">{formatDurationByUnit(durationDraftTotalSec, show.bpm, 'beats')}</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDurationModalCueId(null)}
                className="px-3 py-1.5 rounded-lg bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-xs font-semibold text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="duration-modal-apply"
                onClick={() => {
                  const clampedDur = clampCueDurationSec(durationDraftTotalSec);
                  const clampedStart = Math.max(0, Math.round(durationDraftStartSec * 100) / 100);
                  const fadeInVal = Math.round(durationDraftFadeInSec * 100) / 100;
                  const fadeOutVal = Math.round(durationDraftFadeOutSec * 100) / 100;
                  const targetIds =
                    selectedCueIds.length > 1
                      ? selectedCueIds
                      : resolveCueTargetIdsForScope({
                          activeCueId: durationModalCue.id,
                          selectedCueIds,
                          show,
                          stageTracks,
                          scope: editScope,
                        });
                  const { show: nextShow } = applyUniversalCuePatch(
                    show,
                    targetIds.length > 0 ? targetIds : [durationModalCue.id],
                    (prev) => ({
                      ...prev,
                      timeSec: clampedStart,
                      durationSec: clampedDur,
                      fadeSec: fadeInVal,
                      fadeOutSec: fadeOutVal,
                    })
                  );
                  commitShow(nextShow);
                  setDurationModalCueId(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {(() => {
                  const n =
                    selectedCueIds.length > 1
                      ? selectedCueIds.length
                      : resolveCueTargetIdsForScope({
                          activeCueId: durationModalCue.id,
                          selectedCueIds,
                          show,
                          stageTracks,
                          scope: editScope,
                        }).length;
                  return n > 1 ? `Apply Timing (${n}×)` : 'Apply Timing';
                })()}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Marker Editor Modal */}
      {editingMarkerId && (
        <div
          data-testid="tc-marker-editor-modal"
          className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingMarkerId(null)}
        >
          <div
            className="w-full max-w-[300px] rounded-xl bg-[#111622] border border-[#2a3448] shadow-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-display font-bold text-slate-100">Edit Marker</span>
              <button
                type="button"
                onClick={() => setEditingMarkerId(null)}
                aria-label="Close marker editor"
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              maxLength={20}
              value={markerDraftLabel}
              onChange={(e) => setMarkerDraftLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveMarkerEdit();
              }}
              aria-label="Marker Label"
              className="w-full h-8 px-2.5 rounded-lg bg-[#07090d] border border-[#2a3142] text-xs font-semibold text-slate-100 outline-none focus:border-cyan-400"
            />
            <div className="flex items-center gap-1.5">
              {['#22d3ee', '#f59e0b', '#fb7185', '#a855f7', '#34d399'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setMarkerDraftColor(col)}
                  aria-label={`Color ${col}`}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                    markerDraftColor === col ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => handleDeleteMarker(editingMarkerId)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs font-semibold cursor-pointer"
              >
                Delete
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingMarkerId(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#181d28] border border-[#2a3142] text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveMarkerEdit}
                  className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline Destructive Action Confirm Modal (no window.confirm) */}
      {confirmAction && (
        <div
          data-testid="tc-confirm-modal"
          className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="w-full max-w-[340px] rounded-xl bg-[#111622] border border-rose-500/40 shadow-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/35 flex items-center justify-center shrink-0 text-rose-300">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-display font-bold text-slate-100">
                  {confirmAction === 'clear_all'
                    ? language === 'ar' ? 'مسح كل الكيوز؟' : 'Clear All Cues?'
                    : confirmAction === 'auto_cue'
                    ? language === 'ar' ? 'استبدال الكيوز بالتوزيع التلقائي؟' : 'Replace Cues with Auto-Cue?'
                    : language === 'ar' ? 'تحميل العرض التجريبي؟' : 'Load Demo Show?'}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {confirmAction === 'clear_all'
                    ? language === 'ar'
                      ? 'سيتم حذف جميع الكيوز والعلامات من هذا المسار. يمكنك التراجع بـ Ctrl+Z.'
                      : 'All cues and markers in this timeline will be removed. You can undo with Ctrl+Z.'
                    : language === 'ar'
                    ? 'سيتم استبدال الكيوز الحالية. يمكنك التراجع بـ Ctrl+Z.'
                    : 'Current cues will be replaced. You can undo with Ctrl+Z.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="tc-confirm-cancel"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1.5 rounded-lg bg-[#181d28] hover:bg-[#232a3a] border border-[#2a3142] text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {language === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="tc-confirm-ok"
                onClick={() => {
                  const act = confirmAction;
                  setConfirmAction(null);
                  if (act === 'clear_all') {
                    commitShow({ ...show, cues: [], markers: [] });
                    setSelectedCueId(null);
                  } else if (act === 'auto_cue') {
                    executeAutoCuePlacedStage();
                  } else if (act === 'demo') {
                    commitShow(buildPresetFestivalIntroShow());
                    onSeek(0);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer"
              >
                {language === 'ar' ? 'تأكيد' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
