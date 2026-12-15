import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  CloudRain,
  Flame,
  Wind,
  Trees,
  Waves,
  Sparkles,
  Radio,
  Moon,
  Plus,
  Trash2,
  Sunrise,
} from 'lucide-react';
import {
  AmbientPreset,
  BUILTIN_PRESETS,
  mobileAudio,
  SOUND_LAYERS,
  SoundLayerId,
} from './engine/mobileAudio';

const CUSTOM_PRESETS_KEY = 'reborn_ambient_custom_presets_v1';

const LAYER_ICONS: Record<SoundLayerId, React.FC<{ className?: string }>> = {
  rain: CloudRain,
  campfire: Flame,
  wind: Wind,
  night: Trees,
  waterfall: Waves,
  singing_bowl: Sparkles,
  dawn_drone: Sunrise,
  brown_noise: Radio,
  pink_noise: Radio,
  white_noise: Radio,
};

function formatSleepCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const [snap, setSnap] = useState(() => mobileAudio.getSnapshot());
  const [customPresets, setCustomPresets] = useState<AmbientPreset[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      return raw ? (JSON.parse(raw) as AmbientPreset[]) : [];
    } catch {
      return [];
    }
  });
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const [savingMix, setSavingMix] = useState(false);
  const [newMixName, setNewMixName] = useState('');

  useEffect(() => {
    return mobileAudio.subscribe(() => setSnap(mobileAudio.getSnapshot()));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      /* ignore */
    }
  }, [customPresets]);

  const allPresets = useMemo(
    () => [...BUILTIN_PRESETS, ...customPresets],
    [customPresets]
  );

  const activeCount = Object.values(snap.volumes).filter((v) => v > 0.01).length;

  const handleSaveCustomMix = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newMixName.trim();
    if (!name) return;
    const volumes: Partial<Record<SoundLayerId, number>> = {};
    for (const l of SOUND_LAYERS) {
      if ((snap.volumes[l.id] ?? 0) > 0.01) {
        volumes[l.id] = Number(snap.volumes[l.id].toFixed(2));
      }
    }
    const preset: AmbientPreset = {
      id: `custom_${Date.now()}`,
      name,
      description: `${Object.keys(volumes).length} сл.`,
      volumes,
      custom: true,
    };
    setCustomPresets((prev) => [...prev, preset]);
    mobileAudio.applyPreset(preset);
    setNewMixName('');
    setSavingMix(false);
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#070A12] text-slate-100">
      {/* Living Dawn Aurora Backdrop */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div
          className="animate-aurora-1 absolute -top-[15%] -left-[20%] w-[95vw] h-[95vw] rounded-full blur-[110px] opacity-55"
          style={{
            background:
              'radial-gradient(circle, rgba(66,118,210,0.42) 0%, rgba(30,54,108,0.16) 50%, transparent 75%)',
          }}
        />
        <div
          className="animate-aurora-2 absolute -bottom-[15%] -right-[15%] w-[90vw] h-[90vw] rounded-full blur-[120px] transition-opacity duration-700"
          style={{
            opacity: snap.isPlaying ? 0.72 : 0.35,
            background:
              'radial-gradient(circle, rgba(232,184,109,0.42) 0%, rgba(196,118,84,0.18) 48%, transparent 74%)',
          }}
        />
      </div>

      {/* Main Scrollable Content */}
      <div
        className="relative z-10 max-w-lg mx-auto px-4 pb-36 space-y-4"
        style={{ paddingTop: 'max(18px, env(safe-area-inset-top))' }}
      >
        {/* Top Bar */}
        <header className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-3">
            <img
              src="./icons/icon-180.png"
              alt="Reborn Ambient"
              className="w-10 h-10 rounded-2xl border border-white/15 shadow-lg"
            />
            <div>
              <h1 className="text-sm font-extrabold tracking-[0.14em] uppercase text-white">
                REBORN AMBIENT
              </h1>
              <p className="text-[11px] text-slate-400">
                {snap.isPlaying ? `Играет · ${snap.activePresetName}` : 'Готов к погружению'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTimerMenu((v) => !v)}
              className={`px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                snap.sleepRemainingSec !== null
                  ? 'bg-[#E8B86D]/20 text-[#FDE68A] border border-[#E8B86D]/40'
                  : 'glass-pill text-slate-300'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              {snap.sleepRemainingSec !== null
                ? formatSleepCountdown(snap.sleepRemainingSec)
                : 'Таймер'}
            </button>

            <button
              onClick={() => mobileAudio.resetAll()}
              title="Сбросить"
              className="p-2.5 rounded-full glass-pill text-slate-300 active:scale-95 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Optional Sleep Timer Strip */}
        {showTimerMenu && (
          <div className="glass-panel rounded-3xl p-3 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-300 pl-1">Таймер сна:</span>
            <div className="flex items-center gap-1.5">
              {[15, 30, 45, 60].map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    mobileAudio.setSleepTimer(m);
                    setShowTimerMenu(false);
                  }}
                  className="px-3 py-1.5 rounded-full glass-pill text-xs font-semibold text-white active:scale-95"
                >
                  {m}м
                </button>
              ))}
              {snap.sleepRemainingSec !== null && (
                <button
                  onClick={() => {
                    mobileAudio.setSleepTimer(null);
                    setShowTimerMenu(false);
                  }}
                  className="px-3 py-1.5 rounded-full bg-rose-500/20 text-rose-200 text-xs font-semibold"
                >
                  Сброс
                </button>
              )}
            </div>
          </div>
        )}

        {/* Horizontal Presets Strip */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Атмосферы
            </span>
            <button
              onClick={() => setSavingMix((v) => !v)}
              className="text-xs font-semibold text-[#FDE68A] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Сохранить микс
            </button>
          </div>

          {savingMix && (
            <form onSubmit={handleSaveCustomMix} className="glass-panel rounded-2xl p-2.5 flex gap-2">
              <input
                type="text"
                placeholder="Название микса (напр. Утро 06:00)"
                value={newMixName}
                onChange={(e) => setNewMixName(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white placeholder-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#FDE68A] to-[#E8B86D] text-[#090B10] text-xs font-bold"
              >
                Ок
              </button>
            </form>
          )}

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {allPresets.map((preset) => {
              const isSelected = snap.activePresetName === preset.name;
              return (
                <div
                  key={preset.id}
                  onClick={() => mobileAudio.applyPreset(preset)}
                  className={`shrink-0 w-44 rounded-3xl p-3.5 glass-panel cursor-pointer active:scale-[0.98] transition ${
                    isSelected ? 'border-[#E8B86D]/55 bg-[#E8B86D]/12' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="text-sm font-semibold text-white leading-snug">
                      {preset.name}
                    </div>
                    {preset.custom && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setCustomPresets((prev) => prev.filter((p) => p.id !== preset.id));
                        }}
                        className="p-1 text-slate-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-300/80 mt-1 line-clamp-2">
                    {preset.description}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Sound Layers List */}
        <section className="space-y-3">
          <div className="px-1 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Слои звука
            </span>
            <span className="text-xs text-slate-400 tabular-nums">Активно: {activeCount}</span>
          </div>

          {SOUND_LAYERS.map((layer) => {
            const vol = snap.volumes[layer.id] ?? 0;
            const active = vol > 0.01;
            const Icon = LAYER_ICONS[layer.id];

            return (
              <div
                key={layer.id}
                className={`glass-panel rounded-3xl p-4 transition-all ${
                  active
                    ? 'border-[#E8B86D]/45 bg-gradient-to-br from-[#E8B86D]/14 via-white/[0.04] to-transparent'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <button
                    onClick={() => mobileAudio.setLayerVolume(layer.id, active ? 0 : 0.45)}
                    className="flex items-center gap-3 text-left flex-1 cursor-pointer"
                  >
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center border transition ${
                        active
                          ? 'bg-[#E8B86D]/20 border-[#E8B86D]/45 text-[#FDE68A]'
                          : 'bg-white/[0.05] border-white/[0.08] text-slate-400'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">{layer.name}</div>
                      <div className="text-[11px] text-slate-400">{layer.subtitle}</div>
                    </div>
                  </button>

                  <span className="text-sm font-bold tabular-nums text-slate-200 w-11 text-right">
                    {Math.round(vol * 100)}%
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={vol}
                  onChange={(e) => mobileAudio.setLayerVolume(layer.id, Number(e.target.value))}
                  className="dawn-slider w-full"
                />
              </div>
            );
          })}
        </section>
      </div>

      {/* Sticky Bottom Player Dock */}
      <div
        className="fixed bottom-0 inset-x-0 z-30 px-4 pt-2"
        style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
      >
        <div className="max-w-lg mx-auto glass-panel rounded-3xl px-4 py-3 flex items-center justify-between gap-3 border-white/15 shadow-[0_-10px_40px_rgba(0,0,0,0.6)]">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <Volume2 className="w-4 h-4 text-[#8AB4F8] shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={snap.masterVolume}
              onChange={(e) => mobileAudio.setMasterVolume(Number(e.target.value))}
              className="dawn-slider w-full"
            />
            <span className="text-xs font-semibold tabular-nums text-slate-300 w-9 text-right shrink-0">
              {Math.round(snap.masterVolume * 100)}%
            </span>
          </div>

          <button
            onClick={() => mobileAudio.togglePlay()}
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer ${
              snap.isPlaying
                ? 'bg-gradient-to-br from-[#FDE68A] to-[#E8B86D] text-[#090B10] shadow-[0_0_24px_rgba(232,184,109,0.45)]'
                : 'bg-gradient-to-br from-[#8AB4F8] to-[#A9C8FA] text-[#090B10] shadow-[0_0_24px_rgba(138,180,248,0.38)]'
            }`}
            aria-label={snap.isPlaying ? 'Пауза' : 'Пуск'}
          >
            {snap.isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;
