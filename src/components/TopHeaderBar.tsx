import React, { useState, useRef, useEffect } from 'react';
import {
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  Pencil,
  Redo2,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { TopMode } from '../types/editor';

interface TopHeaderBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  statusLabel: string;
  activeMode: TopMode;
  onModeChange: (mode: TopMode) => void;
  onExportClick: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const TopHeaderBar: React.FC<TopHeaderBarProps> = ({
  projectName,
  onProjectNameChange,
  statusLabel,
  activeMode,
  onModeChange,
  onExportClick,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftName(projectName);
  }, [projectName]);

  useEffect(() => {
    if (isEditingName && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingName]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onProjectNameChange(trimmed);
    } else {
      setDraftName(projectName);
    }
    setIsEditingName(false);
  };

  const modes: { id: TopMode; label: string; icon: React.ReactNode }[] = [
    { id: 'editor', label: 'Editor', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { id: 'source', label: 'Source', icon: <Clapperboard className="w-3.5 h-3.5" /> },
    { id: 'export', label: 'Export', icon: <Download className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-14 shrink-0 bg-[#131722] border-b border-[#1E2433] px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 overflow-hidden">
      {/* Left Zone: Logo, Editable Filename, Status Badge & Undo/Redo */}
      <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#6366F1] flex items-center justify-center shadow-sm">
            <Film className="w-4 h-4 text-white" />
          </div>
          <span className="hidden sm:inline text-base font-bold tracking-tight text-white whitespace-nowrap">
            Captify
          </span>
        </div>

        <div className="h-5 w-px bg-[#1E2433] shrink-0 hidden sm:block" />

        <div className="flex items-center gap-2 min-w-0">
          {isEditingName ? (
            <input
              ref={inputRef}
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') {
                  setDraftName(projectName);
                  setIsEditingName(false);
                }
              }}
              aria-label="Project filename"
              className="bg-[#0B0E14] border border-[#6366F1] rounded-md px-2 py-1 text-xs font-medium text-slate-100 outline-none w-32 sm:w-44 lg:w-56 font-mono-tabular"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingName(true)}
              title="Click to rename project"
              className="group flex items-center gap-1.5 px-1.5 sm:px-2 py-1 rounded-md hover:bg-[#1E2433]/70 transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
            >
              <span className="text-xs font-medium text-slate-200 truncate max-w-[90px] sm:max-w-[140px] lg:max-w-[210px]">
                {projectName}
              </span>
              <Pencil className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </button>
          )}

          <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1E2433] border border-[#2B3347] text-[11px] font-medium text-emerald-400 whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            {statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 ml-0.5 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo"
            aria-label="Undo"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#1E2433] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo"
            aria-label="Redo"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#1E2433] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center Zone: Mode Switcher Tabs */}
      <nav
        aria-label="Workspace mode"
        className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433] shrink-0"
      >
        {modes.map((mode) => {
          const isActive = activeMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => onModeChange(mode.id)}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] ${
                isActive
                  ? 'bg-[#1E2433] text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode.icon}
              <span>{mode.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Zone: Primary Accent Export Button + Profile Monogram */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onExportClick}
          className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBBF24]"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Export Video</span>
          <span className="sm:hidden">Export</span>
        </button>

        <div
          title="Creator Workspace"
          className="w-8 h-8 rounded-full bg-[#1E2433] border border-[#2D3548] flex items-center justify-center text-xs font-semibold text-slate-200 shrink-0"
        >
          DW
        </div>
      </div>
    </header>
  );
};
