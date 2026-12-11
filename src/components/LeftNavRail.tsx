import React from 'react';
import {
  Captions,
  Film,
  Layers,
  Sparkles,
  Type,
  Volume2,
} from 'lucide-react';
import { RailTab } from '../types/editor';

interface LeftNavRailProps {
  activeTab: RailTab;
  onSelectTab: (tab: RailTab) => void;
}

const RAIL_ITEMS: { id: RailTab; label: string; icon: React.ReactNode }[] = [
  { id: 'media', label: 'Media', icon: <Film className="w-[18px] h-[18px]" /> },
  { id: 'transcripts', label: 'Transcripts', icon: <Captions className="w-[18px] h-[18px]" /> },
  { id: 'style', label: 'Caption Style', icon: <Type className="w-[18px] h-[18px]" /> },
  { id: 'animations', label: 'Animations', icon: <Sparkles className="w-[18px] h-[18px]" /> },
  { id: 'presets', label: 'Presets', icon: <Layers className="w-[18px] h-[18px]" /> },
  { id: 'audio', label: 'Audio', icon: <Volume2 className="w-[18px] h-[18px]" /> },
];

export const LeftNavRail: React.FC<LeftNavRailProps> = ({
  activeTab,
  onSelectTab,
}) => {
  return (
    <aside
      aria-label="Tool navigation"
      className="w-[74px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col items-center py-3 gap-1.5 select-none overflow-y-auto studio-scroll"
    >
      {RAIL_ITEMS.map((item) => {
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`w-[62px] py-2.5 px-1 rounded-lg flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] ${
              isActive
                ? 'bg-[#1E2433] text-white border border-[#6366F1]/50 shadow-sm'
                : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E2433]/50 border border-transparent'
            }`}
          >
            <span className={isActive ? 'text-[#6366F1]' : ''}>{item.icon}</span>
            <span className="leading-tight text-center whitespace-nowrap">
              {item.label}
            </span>
          </button>
        );
      })}
    </aside>
  );
};
