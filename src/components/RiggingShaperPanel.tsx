import React, { useMemo } from 'react';
import { FlipVertical2, Maximize2, RotateCcw, Spline } from 'lucide-react';
import type { BlockType, RiggingShapeParams } from '../types/stage';
import {
  RIGGING_PROFILES,
  RIGGING_SHAPE_LIMITS,
  RIGGING_SHAPE_PRESETS,
  hasActiveRiggingShape,
  isLinearShapableTruss,
  normalizeRiggingShape,
  sampleRiggingCurve,
} from '../stage/riggingShaper';

export interface RiggingShaperPanelProps {
  trussType: BlockType;
  fallbackLen?: number;
  value?: RiggingShapeParams;
  onChange: (patch: Partial<RiggingShapeParams>) => void;
  onReset: () => void;
  compact?: boolean;
  heading?: string;
  countLabel?: string;
  /** True when editing 1+ non-linear/complex trusses (ring, arch, wing, roof, etc.) */
  showScaleAxes?: boolean;
  /** Opens fullscreen CAD/Photoshop-style Truss Sculpt Studio modal */
  onOpenStudio?: () => void;
}

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  accentClass: string;
  textClass: string;
  onChange: (next: number) => void;
}

const ShapeSliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  value,
  unit,
  min,
  max,
  step,
  accentClass,
  textClass,
  onChange,
}) => (
  <label htmlFor={id} className="flex flex-col gap-1 cursor-pointer">
    <div className="flex items-center justify-between text-[8.5px] leading-none">
      <span className="font-semibold text-slate-600">{label}</span>
      <span className={`font-mono-tabular font-bold ${textClass}`}>
        {Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}
        {unit}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`w-full h-1.5 cursor-pointer ${accentClass}`}
    />
  </label>
);

export const RiggingShaperPanel: React.FC<RiggingShaperPanelProps> = ({
  trussType,
  fallbackLen = 4,
  value,
  onChange,
  onReset,
  compact = false,
  heading = 'Rigging Shape',
  countLabel,
  showScaleAxes,
  onOpenStudio,
}) => {
  const isLinear = isLinearShapableTruss(trussType);
  const verticalBase = trussType === 'truss_vertical';
  const showAxes = showScaleAxes ?? !isLinear;
  const active = hasActiveRiggingShape(value, trussType, fallbackLen);
  const norm = useMemo(
    () => normalizeRiggingShape(value, trussType, fallbackLen),
    [value, trussType, fallbackLen]
  );

  // Build tiny top/side SVG preview of the centerline curve
  const { frontPath, topPath } = useMemo(() => {
    const ptsFront: Array<[number, number]> = [];
    const ptsTop: Array<[number, number]> = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const s = sampleRiggingCurve(norm, i / steps, 0, verticalBase);
      ptsFront.push([s.pos.x, s.pos.y]);
      ptsTop.push([s.pos.x, s.pos.z]);
    }
    const toSvg = (pts: Array<[number, number]>, invertY: boolean) => {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [px, py] of pts) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const spanX = Math.max(1, maxX - minX);
      const spanY = Math.max(0.8, maxY - minY);
      const scale = Math.min(82 / spanX, 24 / spanY);
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      return pts
        .map(([px, py], idx) => {
          const sx = 46 + (px - cx) * scale;
          const sy = 15 + (invertY ? -(py - cy) : py - cy) * scale;
          return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
        })
        .join(' ');
    };
    return {
      frontPath: toSvg(ptsFront, true),
      topPath: toSvg(ptsTop, false),
    };
  }, [norm, verticalBase]);

  const idPrefix = compact ? 'rig-left' : 'rig-sel';

  return (
    <div
      data-testid={compact ? 'rigging-shaper-compact' : 'rigging-shaper-panel'}
      className={`rounded-lg border border-sky-200 bg-sky-50/60 flex flex-col gap-1.5 ${
        compact ? 'p-1' : 'p-1.5'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <Spline className="w-3 h-3 text-sky-700 shrink-0" />
          <span className="text-[9px] font-bold uppercase tracking-wider text-sky-800 truncate">
            {heading}
          </span>
          {countLabel && (
            <span className="text-[8px] font-mono-tabular font-bold px-1 rounded bg-sky-600 text-white shrink-0">
              {countLabel}
            </span>
          )}
        </div>
        {active && (
          <button
            type="button"
            onClick={onReset}
            aria-label="Reset rigging shape"
            title="Reset truss shape to straight default"
            className="flex items-center gap-0.5 text-[8.5px] font-semibold text-rose-700 hover:underline cursor-pointer shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            {!compact && <span>Reset</span>}
          </button>
        )}
      </div>

      {/* Fullscreen Photoshop/CAD Truss Studio Trigger */}
      {onOpenStudio && (
        <button
          type="button"
          data-testid={compact ? 'open-truss-studio-left-btn' : 'open-truss-studio-btn'}
          onClick={onOpenStudio}
          className={`w-full flex items-center justify-center gap-1 rounded-md !bg-[#0284c7] hover:!bg-[#0369a1] !text-white font-bold cursor-pointer transition-colors shadow-sm ${
            compact ? 'py-1.5 text-[8.5px]' : 'py-1.5 text-[9.5px]'
          }`}
          title="Open fullscreen Truss Sculpt Studio (drag anchors & snap onto stage)"
        >
          <Maximize2 className="w-3 h-3 shrink-0" />
          <span>{compact ? 'Studio' : 'Open Truss Studio'}</span>
        </button>
      )}

      {/* Live dual-plane curve silhouette preview (Front + Top) */}
      {!compact && (
        <div className="grid grid-cols-2 gap-1">
          <div className="rounded border border-slate-200 bg-slate-950 px-1 py-0.5">
            <div className="text-[7px] uppercase font-bold text-slate-400 leading-none mb-0.5">
              Front (X/Y)
            </div>
            <svg viewBox="0 0 92 30" className="w-full h-6 block" aria-hidden="true">
              <line x1="4" y1="15" x2="88" y2="15" stroke="#334155" strokeDasharray="2 2" strokeWidth="0.7" />
              <path d={frontPath} fill="none" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="rounded border border-slate-200 bg-slate-950 px-1 py-0.5">
            <div className="text-[7px] uppercase font-bold text-slate-400 leading-none mb-0.5">
              Top (X/Z)
            </div>
            <svg viewBox="0 0 92 30" className="w-full h-6 block" aria-hidden="true">
              <line x1="4" y1="15" x2="88" y2="15" stroke="#334155" strokeDasharray="2 2" strokeWidth="0.7" />
              <path d={topPath} fill="none" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      )}

      {/* Instant Shaping Presets */}
      <div className={`grid gap-0.5 ${compact ? 'grid-cols-2' : 'grid-cols-4'}`}>
        {RIGGING_SHAPE_PRESETS.slice(0, compact ? 6 : 8).map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`${idPrefix}-preset-${preset.id}`}
            onClick={() => {
              if (preset.id === 'straight') onReset();
              else onChange(preset.shape);
            }}
            className="py-1 px-1 rounded border border-slate-300 bg-white hover:bg-sky-100 hover:border-sky-400 text-[8px] font-bold text-slate-900 cursor-pointer transition-colors truncate"
            title={`Apply ${preset.label} rigging shape`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Structural Chord Profile (for linear/parametric trusses) */}
      {isLinear && (
        <div className="flex flex-col gap-0.5">
          <div className="text-[7.5px] font-bold uppercase text-slate-600">Profile</div>
          <div className="grid grid-cols-2 gap-0.5">
            {RIGGING_PROFILES.map((prof) => {
              const isSelected = norm.profile === prof.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  data-testid={`${idPrefix}-profile-${prof.id}`}
                  onClick={() => onChange({ profile: prof.id })}
                  title={prof.label}
                  className={`py-1 px-1 rounded border text-[8px] font-bold cursor-pointer transition-colors ${
                    isSelected
                      ? '!bg-[#0284c7] !border-[#0369a1] !text-white'
                      : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {prof.short}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary Parametric Shaping Sliders */}
      <div className="flex flex-col gap-1.5 pt-0.5">
        {isLinear && (
          <ShapeSliderRow
            id={`${idPrefix}-length`}
            label={verticalBase ? 'Height' : 'Length'}
            value={norm.length}
            unit="m"
            min={RIGGING_SHAPE_LIMITS.length.min}
            max={RIGGING_SHAPE_LIMITS.length.max}
            step={RIGGING_SHAPE_LIMITS.length.step}
            accentClass="accent-sky-600"
            textClass="text-sky-700"
            onChange={(length) => onChange({ length })}
          />
        )}

        <ShapeSliderRow
          id={`${idPrefix}-bend`}
          label="Bend / Curve"
          value={norm.bendDeg}
          unit="°"
          min={RIGGING_SHAPE_LIMITS.bendDeg.min}
          max={RIGGING_SHAPE_LIMITS.bendDeg.max}
          step={RIGGING_SHAPE_LIMITS.bendDeg.step}
          accentClass="accent-amber-500"
          textClass="text-amber-700"
          onChange={(bendDeg) => onChange({ bendDeg })}
        />

        <ShapeSliderRow
          id={`${idPrefix}-arch`}
          label={verticalBase ? 'Lean / Bow' : 'Arch Rise'}
          value={norm.archHeight}
          unit="m"
          min={RIGGING_SHAPE_LIMITS.archHeight.min}
          max={RIGGING_SHAPE_LIMITS.archHeight.max}
          step={RIGGING_SHAPE_LIMITS.archHeight.step}
          accentClass="accent-emerald-600"
          textClass="text-emerald-700"
          onChange={(archHeight) => onChange({ archHeight })}
        />

        <ShapeSliderRow
          id={`${idPrefix}-wave`}
          label="S-Wave"
          value={norm.sCurve}
          unit="m"
          min={RIGGING_SHAPE_LIMITS.sCurve.min}
          max={RIGGING_SHAPE_LIMITS.sCurve.max}
          step={RIGGING_SHAPE_LIMITS.sCurve.step}
          accentClass="accent-violet-600"
          textClass="text-violet-700"
          onChange={(sCurve) => onChange({ sCurve })}
        />

        <ShapeSliderRow
          id={`${idPrefix}-twist`}
          label="Twist"
          value={norm.twistDeg}
          unit="°"
          min={RIGGING_SHAPE_LIMITS.twistDeg.min}
          max={RIGGING_SHAPE_LIMITS.twistDeg.max}
          step={RIGGING_SHAPE_LIMITS.twistDeg.step}
          accentClass="accent-fuchsia-600"
          textClass="text-fuchsia-700"
          onChange={(twistDeg) => onChange({ twistDeg })}
        />

        {isLinear && !compact && (
          <>
            <ShapeSliderRow
              id={`${idPrefix}-section`}
              label="Section Width"
              value={norm.sectionSize * 2}
              unit="m"
              min={RIGGING_SHAPE_LIMITS.sectionSize.min * 2}
              max={RIGGING_SHAPE_LIMITS.sectionSize.max * 2}
              step={RIGGING_SHAPE_LIMITS.sectionSize.step * 2}
              accentClass="accent-slate-600"
              textClass="text-slate-700"
              onChange={(fullWidth) => onChange({ sectionSize: fullWidth * 0.5 })}
            />
            <ShapeSliderRow
              id={`${idPrefix}-taper`}
              label="End Taper"
              value={norm.taper}
              unit="×"
              min={RIGGING_SHAPE_LIMITS.taper.min}
              max={RIGGING_SHAPE_LIMITS.taper.max}
              step={RIGGING_SHAPE_LIMITS.taper.step}
              accentClass="accent-rose-600"
              textClass="text-rose-700"
              onChange={(taper) => onChange({ taper })}
            />
            <ShapeSliderRow
              id={`${idPrefix}-bays`}
              label="Brace Bays"
              value={norm.bays}
              unit=""
              min={RIGGING_SHAPE_LIMITS.bays.min}
              max={RIGGING_SHAPE_LIMITS.bays.max}
              step={1}
              accentClass="accent-cyan-600"
              textClass="text-cyan-700"
              onChange={(bays) => onChange({ bays })}
            />
          </>
        )}

        {showAxes && !compact && (
          <>
            <div className="h-px bg-sky-200/80 my-0.5" />
            <div className="text-[7.5px] font-bold uppercase text-slate-500">
              Shape Scale (X / Y / Z)
            </div>
            <ShapeSliderRow
              id={`${idPrefix}-sx`}
              label="Width Scale X"
              value={norm.scaleX}
              unit="×"
              min={RIGGING_SHAPE_LIMITS.scale.min}
              max={RIGGING_SHAPE_LIMITS.scale.max}
              step={RIGGING_SHAPE_LIMITS.scale.step}
              accentClass="accent-rose-600"
              textClass="text-rose-700"
              onChange={(scaleX) => onChange({ scaleX })}
            />
            <ShapeSliderRow
              id={`${idPrefix}-sy`}
              label="Height Scale Y"
              value={norm.scaleY}
              unit="×"
              min={RIGGING_SHAPE_LIMITS.scale.min}
              max={RIGGING_SHAPE_LIMITS.scale.max}
              step={RIGGING_SHAPE_LIMITS.scale.step}
              accentClass="accent-emerald-600"
              textClass="text-emerald-700"
              onChange={(scaleY) => onChange({ scaleY })}
            />
            <ShapeSliderRow
              id={`${idPrefix}-sz`}
              label="Depth Scale Z"
              value={norm.scaleZ}
              unit="×"
              min={RIGGING_SHAPE_LIMITS.scale.min}
              max={RIGGING_SHAPE_LIMITS.scale.max}
              step={RIGGING_SHAPE_LIMITS.scale.step}
              accentClass="accent-sky-600"
              textClass="text-sky-700"
              onChange={(scaleZ) => onChange({ scaleZ })}
            />
          </>
        )}
      </div>

      {/* Quick Flip Arch toggle */}
      <button
        type="button"
        onClick={() => onChange({ flipY: !norm.flipY })}
        className={`flex items-center justify-center gap-1 py-1 rounded border text-[8.5px] font-bold cursor-pointer transition-colors ${
          norm.flipY
            ? 'bg-sky-600 border-sky-700 text-white'
            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
        }`}
      >
        <FlipVertical2 className="w-3 h-3 shrink-0" />
        <span>{compact ? (norm.flipY ? 'Flip ON' : 'Flip') : norm.flipY ? 'Curve Flipped' : 'Flip Curve ↑/↓'}</span>
      </button>
    </div>
  );
};
