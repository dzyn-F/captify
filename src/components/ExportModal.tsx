import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, X } from 'lucide-react';
import { AspectRatioOption } from '../types/editor';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  aspectRatio: AspectRatioOption;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  projectName,
  aspectRatio,
}) => {
  const [resolution, setResolution] = useState<'1080p' | '4k'>('1080p');
  const [fps, setFps] = useState<'30' | '60'>('60');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setExporting(false);
      setProgress(0);
      setDone(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!exporting) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          window.clearInterval(timer);
          setExporting(false);
          setDone(true);
          return 100;
        }
        return prev + 10;
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [exporting]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#131722] border border-[#1E2433] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2433] flex items-center justify-between">
          <h3 id="export-modal-title" className="text-sm font-semibold text-white">
            Export Video
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#1E2433] flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">
                {projectName}
              </div>
              <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                {aspectRatio} · MP4 (H.264)
              </div>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#FBBF24] shrink-0">
              00:24.00
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1.5">
                Resolution
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
                {(['1080p', '4k'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => setResolution(res)}
                    className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                      resolution === res
                        ? 'bg-[#1E2433] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {res.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1.5">
                Frame Rate
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
                {(['30', '60'] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setFps(rate)}
                    className={`py-1.5 rounded-md text-xs font-mono-tabular font-medium transition-colors ${
                      fps === rate
                        ? 'bg-[#1E2433] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rate} fps
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-200">
              Burn styled captions into video
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={burnCaptions}
              onClick={() => setBurnCaptions((b) => !b)}
              className={`relative w-9 h-5 rounded-full transition-colors ${
                burnCaptions ? 'bg-[#6366F1]' : 'bg-[#1E2433]'
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                  burnCaptions ? 'translate-x-[19px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          {(exporting || done) && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 flex items-center gap-1.5">
                  {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  {done ? 'Render complete (UI preview)' : 'Preparing frames...'}
                </span>
                <span className="font-mono-tabular text-slate-300">
                  {progress}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#0B0E14] overflow-hidden border border-[#1E2433]">
                <div
                  className="h-full bg-[#6366F1] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1E2433] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              setDone(false);
              setProgress(0);
              setExporting(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{done ? 'Render Again' : exporting ? 'Rendering...' : 'Start Export'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
