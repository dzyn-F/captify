import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Minus,
  Plus,
  RotateCcw,
  Smile,
  Underline,
  Volume2,
} from 'lucide-react';
import {
  CaptionAnimationType,
  CaptionPreset,
  CaptionStyleConfig,
} from '../types/editor';
import { FONT_OPTIONS } from '../data/mockEditorData';

interface RightInspectorPanelProps {
  styleConfig: CaptionStyleConfig;
  presets: CaptionPreset[];
  onApplyPreset: (preset: CaptionPreset) => void;
  onChangeStyle: (patch: Partial<CaptionStyleConfig>) => void;
  onResetStyle: () => void;
  width: number;
}

const clampPosition = (val: number) => Math.min(50, Math.max(-50, Math.round(val)));

export const RightInspectorPanel: React.FC<RightInspectorPanelProps> = ({
  styleConfig,
  presets,
  onApplyPreset,
  onChangeStyle,
  onResetStyle,
  width,
}) => {
  const [posXDraft, setPosXDraft] = useState(String(styleConfig.positionX));
  const [posYDraft, setPosYDraft] = useState(String(styleConfig.positionY));

  useEffect(() => {
    setPosXDraft(String(styleConfig.positionX));
  }, [styleConfig.positionX]);

  useEffect(() => {
    setPosYDraft(String(styleConfig.positionY));
  }, [styleConfig.positionY]);
  return (
    <aside
      aria-label="Caption Styling"
      style={{ width }}
      className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
    >
      {/* Inspector Header */}
      <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold text-white tracking-tight">
          Caption Styling
        </h2>
        <button
          type="button"
          onClick={onResetStyle}
          title="Reset to default preset"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Scrollable Inspector Sections */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-5">
        {/* 1. Style Presets */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Style Presets
            </span>
            <span className="text-[11px] text-slate-500">
              {presets.find((p) => p.id === styleConfig.presetId)?.name ?? 'Custom'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {presets.map((preset) => {
              const isSelected = styleConfig.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  className="group text-center focus-visible:outline-none"
                >
                  <div
                    className={`h-12 rounded-lg flex items-center justify-center px-1.5 border transition-all ${
                      isSelected
                        ? 'border-[#6366F1] ring-2 ring-[#6366F1]/35'
                        : 'border-[#1E2433] group-hover:border-[#2F3952]'
                    }`}
                    style={{ background: preset.previewBg }}
                  >
                    <span
                      className="text-[11px] font-extrabold leading-tight tracking-tight"
                      style={{ color: preset.previewAccent }}
                    >
                      {preset.name.split(' ')[0]}
                      <br />
                      {preset.name.split(' ')[1] ?? ''}
                    </span>
                  </div>
                  <span
                    className={`block mt-1 text-[10px] truncate ${
                      isSelected
                        ? 'text-white font-semibold'
                        : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  >
                    {preset.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-px bg-[#1E2433]" />

        {/* 2. Typography Controls */}
        <div className="space-y-3">
          <span className="block text-xs font-medium text-slate-300">
            Typography
          </span>

          {/* Font Selector + Size Input */}
          <div className="grid grid-cols-[minmax(0,1fr)_84px] gap-2">
            <select
              value={styleConfig.fontFamily}
              onChange={(e) => onChangeStyle({ fontFamily: e.target.value })}
              aria-label="Font family"
              className="bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none cursor-pointer truncate"
            >
              {FONT_OPTIONS.map((font) => (
                <option key={font.label} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>

            <div className="flex items-center bg-[#0B0E14] border border-[#1E2433] rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  onChangeStyle({
                    fontSize: Math.max(20, styleConfig.fontSize - 2),
                  })
                }
                aria-label="Decrease font size"
                className="px-1.5 py-1.5 text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="number"
                min={20}
                max={80}
                value={styleConfig.fontSize}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!Number.isNaN(val)) {
                    onChangeStyle({
                      fontSize: Math.min(80, Math.max(20, val)),
                    });
                  }
                }}
                aria-label="Font size in pixels"
                className="w-full bg-transparent text-center text-xs font-mono-tabular text-slate-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                onClick={() =>
                  onChangeStyle({
                    fontSize: Math.min(80, styleConfig.fontSize + 2),
                  })
                }
                aria-label="Increase font size"
                className="px-1.5 py-1.5 text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Formatting & Alignment Row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {/* Case & Underline */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
              <button
                type="button"
                onClick={() =>
                  onChangeStyle({ uppercase: !styleConfig.uppercase })
                }
                title="Toggle Uppercase"
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                  styleConfig.uppercase
                    ? 'bg-[#1E2433] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {styleConfig.uppercase ? 'AA' : 'Aa'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeStyle({ underline: !styleConfig.underline })
                }
                title="Toggle Underline"
                aria-label="Toggle underline"
                className={`p-1 rounded transition-colors ${
                  styleConfig.underline
                    ? 'bg-[#1E2433] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Underline className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Alignment Buttons */}
            <div
              role="group"
              aria-label="Caption alignment"
              className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]"
            >
              {(
                [
                  { id: 'left', posX: -50, icon: <AlignLeft className="w-3.5 h-3.5" /> },
                  { id: 'center', posX: 0, icon: <AlignCenter className="w-3.5 h-3.5" /> },
                  { id: 'right', posX: 50, icon: <AlignRight className="w-3.5 h-3.5" /> },
                ] as const
              ).map((item) => {
                const active = styleConfig.alignment === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onChangeStyle({
                        alignment: item.id,
                        positionX: item.posX,
                      })
                    }
                    aria-label={`Align ${item.id}`}
                    className={`p-1 rounded transition-colors ${
                      active
                        ? 'bg-[#6366F1] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.icon}
                  </button>
                );
              })}
            </div>

            {/* Letter Spacing */}
            <button
              type="button"
              onClick={() =>
                onChangeStyle({
                  letterSpacing: styleConfig.letterSpacing === 0 ? 2 : 0,
                })
              }
              title="Toggle wide letter spacing"
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                styleConfig.letterSpacing > 0
                  ? 'bg-[#1E2433] border-[#6366F1]/60 text-white'
                  : 'bg-[#0B0E14] border-[#1E2433] text-slate-400 hover:text-slate-200'
              }`}
            >
              Spacing
            </button>
          </div>

          {/* Position Sub-Section */}
          <div className="pt-2.5 mt-1 border-t border-[#1E2433]/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-300">
                Position
              </span>
              {(styleConfig.positionX !== 0 || styleConfig.positionY !== 35) && (
                <button
                  type="button"
                  onClick={() => onChangeStyle({ positionX: 0, positionY: 35 })}
                  className="text-[10px] font-medium text-slate-400 hover:text-[#6366F1] transition-colors"
                >
                  Reset pos
                </button>
              )}
            </div>

            {/* Position X */}
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="caption-pos-x-slider"
                className="text-[11px] font-mono-tabular text-slate-400 w-3.5 shrink-0"
              >
                X
              </label>
              <input
                id="caption-pos-x-slider"
                type="range"
                min={-50}
                max={50}
                step={1}
                value={styleConfig.positionX}
                onChange={(e) =>
                  onChangeStyle({ positionX: clampPosition(Number(e.target.value)) })
                }
                aria-label="Caption horizontal position X slider"
                className="flex-1 min-w-0 studio-range"
              />
              <input
                type="number"
                min={-50}
                max={50}
                step={1}
                value={posXDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPosXDraft(raw);
                  if (raw === '' || raw === '-') return;
                  const parsed = Number(raw);
                  if (!Number.isNaN(parsed)) {
                    onChangeStyle({ positionX: clampPosition(parsed) });
                  }
                }}
                onBlur={() => {
                  const parsed = Number(posXDraft);
                  const next = Number.isNaN(parsed) || posXDraft.trim() === '' || posXDraft === '-'
                    ? styleConfig.positionX
                    : clampPosition(parsed);
                  setPosXDraft(String(next));
                  if (next !== styleConfig.positionX) {
                    onChangeStyle({ positionX: next });
                  }
                }}
                aria-label="Caption horizontal position X value"
                className="w-14 shrink-0 bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-md px-1.5 py-1 text-center text-[11px] font-mono-tabular text-slate-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
            </div>

            {/* Position Y */}
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="caption-pos-y-slider"
                className="text-[11px] font-mono-tabular text-slate-400 w-3.5 shrink-0"
              >
                Y
              </label>
              <input
                id="caption-pos-y-slider"
                type="range"
                min={-50}
                max={50}
                step={1}
                value={styleConfig.positionY}
                onChange={(e) =>
                  onChangeStyle({ positionY: clampPosition(Number(e.target.value)) })
                }
                aria-label="Caption vertical position Y slider"
                className="flex-1 min-w-0 studio-range"
              />
              <input
                type="number"
                min={-50}
                max={50}
                step={1}
                value={posYDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPosYDraft(raw);
                  if (raw === '' || raw === '-') return;
                  const parsed = Number(raw);
                  if (!Number.isNaN(parsed)) {
                    onChangeStyle({ positionY: clampPosition(parsed) });
                  }
                }}
                onBlur={() => {
                  const parsed = Number(posYDraft);
                  const next = Number.isNaN(parsed) || posYDraft.trim() === '' || posYDraft === '-'
                    ? styleConfig.positionY
                    : clampPosition(parsed);
                  setPosYDraft(String(next));
                  if (next !== styleConfig.positionY) {
                    onChangeStyle({ positionY: next });
                  }
                }}
                aria-label="Caption vertical position Y value"
                className="w-14 shrink-0 bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-md px-1.5 py-1 text-center text-[11px] font-mono-tabular text-slate-100 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
            </div>
          </div>
        </div>

        <div className="h-px bg-[#1E2433]" />

        {/* 3. Colors & Effects */}
        <div className="space-y-3">
          <span className="block text-xs font-medium text-slate-300">
            Colors &amp; Effects
          </span>

          {/* Fill Color */}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="fill-color-picker"
              className="text-xs text-slate-300"
            >
              Fill
            </label>
            <div className="flex items-center gap-2 bg-[#0B0E14] border border-[#1E2433] rounded-lg px-2 py-1">
              <input
                id="fill-color-picker"
                type="color"
                value={styleConfig.fillColor}
                onChange={(e) => onChangeStyle({ fillColor: e.target.value })}
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
              />
              <span className="text-[11px] font-mono-tabular text-slate-300 uppercase w-16">
                {styleConfig.fillColor}
              </span>
            </div>
          </div>

          {/* Outline Color & Width */}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="outline-color-picker"
              className="text-xs text-slate-300"
            >
              Outline
            </label>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1.5 bg-[#0B0E14] border border-[#1E2433] rounded-lg px-2 py-1">
                <input
                  id="outline-color-picker"
                  type="color"
                  value={styleConfig.outlineColor}
                  onChange={(e) =>
                    onChangeStyle({ outlineColor: e.target.value })
                  }
                  className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                />
              </div>
              <select
                value={styleConfig.outlineWidth}
                onChange={(e) =>
                  onChangeStyle({ outlineWidth: Number(e.target.value) })
                }
                aria-label="Outline thickness"
                className="bg-[#0B0E14] border border-[#1E2433] rounded-lg px-2 py-1.5 text-[11px] font-mono-tabular text-slate-200 outline-none cursor-pointer"
              >
                <option value={0}>0px</option>
                <option value={2}>2px</option>
                <option value={4}>4px</option>
                <option value={6}>6px</option>
                <option value={8}>8px</option>
              </select>
            </div>
          </div>

          {/* Shadow Toggle */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-300">Shadow</span>
            <button
              type="button"
              role="switch"
              aria-checked={styleConfig.shadowEnabled}
              onClick={() =>
                onChangeStyle({ shadowEnabled: !styleConfig.shadowEnabled })
              }
              className={`px-3 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                styleConfig.shadowEnabled
                  ? 'bg-[#1E2433] border-[#6366F1]/60 text-white'
                  : 'bg-[#0B0E14] border-[#1E2433] text-slate-400 hover:text-slate-200'
              }`}
            >
              {styleConfig.shadowEnabled ? 'Soft Glow On' : 'Off'}
            </button>
          </div>

          {/* Highlight Word Color */}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="highlight-color-picker"
              className="text-xs text-slate-300"
            >
              Highlight word
            </label>
            <div className="flex items-center gap-2 bg-[#0B0E14] border border-[#1E2433] rounded-lg px-2 py-1">
              <input
                id="highlight-color-picker"
                type="color"
                value={styleConfig.highlightColor}
                onChange={(e) =>
                  onChangeStyle({ highlightColor: e.target.value })
                }
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
              />
              <span className="text-[11px] font-mono-tabular text-[#FBBF24] uppercase w-16">
                {styleConfig.highlightColor}
              </span>
            </div>
          </div>
        </div>

        <div className="h-px bg-[#1E2433]" />

        {/* 4. Animation & Smart Toggles */}
        <div className="space-y-3">
          <span className="block text-xs font-medium text-slate-300">
            Animation &amp; Dynamics
          </span>

          <select
            value={styleConfig.animationType}
            onChange={(e) =>
              onChangeStyle({
                animationType: e.target.value as CaptionAnimationType,
              })
            }
            aria-label="Caption animation"
            className="w-full bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none cursor-pointer"
          >
            <option value="word-bounce">Word-by-word bounce</option>
            <option value="karaoke-sweep">Karaoke sweep</option>
            <option value="pop-scale">Pop scale</option>
            <option value="fade-slide">Minimal fade slide</option>
          </select>

          {/* Auto-Emojis Toggle */}
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              <Smile className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Auto-Emojis</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={styleConfig.autoEmojis}
              aria-label="Toggle Auto-Emojis"
              onClick={() =>
                onChangeStyle({ autoEmojis: !styleConfig.autoEmojis })
              }
              className={`relative w-9 h-5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] ${
                styleConfig.autoEmojis ? 'bg-[#6366F1]' : 'bg-[#1E2433]'
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                  styleConfig.autoEmojis
                    ? 'translate-x-[19px]'
                    : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          {/* Sound FX Toggle */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              <Volume2 className="w-3.5 h-3.5 text-[#6366F1]" />
              <span>Sound FX</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={styleConfig.soundFx}
              aria-label="Toggle Sound FX"
              onClick={() => onChangeStyle({ soundFx: !styleConfig.soundFx })}
              className={`relative w-9 h-5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] ${
                styleConfig.soundFx ? 'bg-[#6366F1]' : 'bg-[#1E2433]'
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                  styleConfig.soundFx
                    ? 'translate-x-[19px]'
                    : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
