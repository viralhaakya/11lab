interface AgeRangeSliderProps {
  min?: number;
  max?: number;
  valueMin: number;
  valueMax: number;
  onChange: (nextMin: number, nextMax: number) => void;
  compact?: boolean;
}

export const AGE_QUICK_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: 'All', min: 10, max: 80 },
  { label: 'Kids', min: 10, max: 13 },
  { label: 'Teens', min: 14, max: 19 },
  { label: 'Adults', min: 20, max: 45 },
  { label: 'Mature', min: 46, max: 60 },
  { label: 'Old Age', min: 61, max: 80 },
];

export function AgeRangeSlider({
  min = 10,
  max = 80,
  valueMin,
  valueMax,
  onChange,
  compact = false,
}: AgeRangeSliderProps) {
  const safeMin = Math.max(min, Math.min(valueMin, valueMax));
  const safeMax = Math.min(max, Math.max(valueMin, valueMax));
  const leftPercent = ((safeMin - min) / (max - min)) * 100;
  const widthPercent = ((safeMax - safeMin) / (max - min)) * 100;

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700">Age Range</span>
        <span className="font-mono text-[11px] font-semibold text-[#1D4ED8] tabular-nums">
          {safeMin} – {safeMax} yrs
        </span>
      </div>

      {/* Dual-thumb range slider */}
      <div className="relative flex h-6 items-center">
        <div className="h-1.5 w-full rounded-full bg-slate-200" />
        <div
          className="absolute h-1.5 rounded-full bg-[#1D4ED8]"
          style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
        />

        <input
          type="range"
          min={min}
          max={max}
          value={safeMin}
          aria-label="Minimum speaker age"
          onChange={(e) => {
            const v = Number(e.target.value);
            onChange(Math.min(v, safeMax), safeMax);
          }}
          className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-slate-900 [&::-webkit-slider-thumb]:shadow [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-slate-900 [&::-moz-range-thumb]:shadow [&::-moz-range-thumb]:cursor-pointer"
        />
        <input
          type="range"
          min={min}
          max={max}
          value={safeMax}
          aria-label="Maximum speaker age"
          onChange={(e) => {
            const v = Number(e.target.value);
            onChange(safeMin, Math.max(v, safeMin));
          }}
          className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-[#1D4ED8] [&::-webkit-slider-thumb]:shadow [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-[#1D4ED8] [&::-moz-range-thumb]:shadow [&::-moz-range-thumb]:cursor-pointer"
        />
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {AGE_QUICK_PRESETS.map((preset) => {
            const active = safeMin === preset.min && safeMax === preset.max;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChange(preset.min, preset.max)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
