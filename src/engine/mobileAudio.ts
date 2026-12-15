export type SoundLayerId =
  | 'rain'
  | 'campfire'
  | 'wind'
  | 'night'
  | 'waterfall'
  | 'singing_bowl'
  | 'dawn_drone'
  | 'brown_noise'
  | 'pink_noise'
  | 'white_noise';

export interface SoundLayerDef {
  id: SoundLayerId;
  name: string;
  subtitle: string;
  kind: 'file' | 'procedural';
  src?: string;
}

export const SOUND_LAYERS: SoundLayerDef[] = [
  { id: 'rain', name: 'Дождь по стеклу', subtitle: 'Мягкий живой цикл', kind: 'file', src: './sounds/rain.mp3' },
  { id: 'campfire', name: 'Треск камина', subtitle: 'Уютное тепло огня', kind: 'file', src: './sounds/campfire.mp3' },
  { id: 'wind', name: 'Утренний ветер', subtitle: 'Свежий поток воздуха', kind: 'file', src: './sounds/wind.mp3' },
  { id: 'night', name: 'Рассветный лес', subtitle: 'Тишина природы', kind: 'file', src: './sounds/night.mp3' },
  { id: 'waterfall', name: 'Горный поток', subtitle: 'Ровный шум воды', kind: 'file', src: './sounds/waterfall.mp3' },
  { id: 'singing_bowl', name: 'Поющая чаша', subtitle: 'Медитативный резонанс', kind: 'file', src: './sounds/singing-bowl.mp3' },
  { id: 'dawn_drone', name: 'Рассветный эмбиент', subtitle: 'Тёплый гармонический пэд', kind: 'procedural' },
  { id: 'brown_noise', name: 'Коричневый шум', subtitle: 'Глубокий мягкий гул', kind: 'procedural' },
  { id: 'pink_noise', name: 'Розовый шум', subtitle: 'Сбалансированный фон', kind: 'procedural' },
  { id: 'white_noise', name: 'Белый шум', subtitle: 'Чистая маскировка шумов', kind: 'procedural' },
];

export interface AmbientPreset {
  id: string;
  name: string;
  description: string;
  volumes: Partial<Record<SoundLayerId, number>>;
  custom?: boolean;
}

export const BUILTIN_PRESETS: AmbientPreset[] = [
  {
    id: 'dawn_focus',
    name: 'Дисциплина рассвета',
    description: 'Дождь + рассветный эмбиент',
    volumes: { rain: 0.45, dawn_drone: 0.35, brown_noise: 0.18 },
  },
  {
    id: 'fireplace_read',
    name: 'Чтение у камина',
    description: 'Треск огня + дождь за окном',
    volumes: { campfire: 0.62, rain: 0.32 },
  },
  {
    id: 'meditation',
    name: 'Тишина и покой',
    description: 'Поющая чаша + ветер + эмбиент',
    volumes: { singing_bowl: 0.42, wind: 0.25, dawn_drone: 0.35 },
  },
  {
    id: 'deep_noise',
    name: 'Глубокий сон / фокус',
    description: 'Коричневый и розовый шум',
    volumes: { brown_noise: 0.58, pink_noise: 0.24 },
  },
];

interface ActiveNode {
  gain: GainNode;
  stop: () => void;
}

const STORAGE_MIX_KEY = 'reborn_ambient_last_mix_v1';

class MobileAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private streamAudioEl: HTMLAudioElement | null = null;
  private usingStreamBridge = false;

  private isPlaying = false;
  private masterVolume = 0.8;
  private activePresetName = 'Свой микс';
  private volumes: Record<SoundLayerId, number> = {
    rain: 0.45,
    campfire: 0,
    wind: 0,
    night: 0,
    waterfall: 0,
    singing_bowl: 0,
    dawn_drone: 0.35,
    brown_noise: 0.18,
    pink_noise: 0,
    white_noise: 0,
  };

  private decodedBuffers = new Map<SoundLayerId, AudioBuffer>();
  private loadingBuffers = new Map<SoundLayerId, Promise<AudioBuffer | null>>();
  private activeNodes = new Map<SoundLayerId, ActiveNode>();
  private listeners = new Set<() => void>();

  // Sleep timer state
  private sleepEndAt: number | null = null;
  private sleepTimerId: number | null = null;

  constructor() {
    this.restoreLastMix();
  }

  private restoreLastMix() {
    try {
      const raw = localStorage.getItem(STORAGE_MIX_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        masterVolume?: number;
        volumes?: Partial<Record<SoundLayerId, number>>;
        activePresetName?: string;
      };
      if (typeof parsed.masterVolume === 'number') {
        this.masterVolume = Math.max(0, Math.min(1, parsed.masterVolume));
      }
      if (parsed.volumes) {
        for (const l of SOUND_LAYERS) {
          if (typeof parsed.volumes[l.id] === 'number') {
            this.volumes[l.id] = Math.max(0, Math.min(1, parsed.volumes[l.id]!));
          }
        }
      }
      if (parsed.activePresetName) {
        this.activePresetName = parsed.activePresetName;
      }
    } catch {
      /* ignore storage errors */
    }
  }

  private saveLastMix() {
    try {
      localStorage.setItem(
        STORAGE_MIX_KEY,
        JSON.stringify({
          masterVolume: this.masterVolume,
          volumes: this.volumes,
          activePresetName: this.activePresetName,
        })
      );
    } catch {
      /* ignore storage errors */
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.saveLastMix();
    this.listeners.forEach((fn) => fn());
  }

  getSnapshot() {
    return {
      isPlaying: this.isPlaying,
      masterVolume: this.masterVolume,
      volumes: { ...this.volumes },
      activePresetName: this.activePresetName,
      sleepRemainingSec: this.sleepEndAt
        ? Math.max(0, Math.ceil((this.sleepEndAt - Date.now()) / 1000))
        : null,
    };
  }

  /**
   * Initializes AudioContext + iOS background MediaStream <audio> bridge.
   * Must be called directly inside a user gesture handler on iPhone.
   */
  private ensurePipeline(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      // Route Web Audio through a MediaStream -> <audio> so iPhone keeps playing when locked
      // and exposes native Lock Screen / Control Center play/pause controls.
      const canStream = typeof this.ctx.createMediaStreamDestination === 'function';
      if (canStream) {
        try {
          const dest = this.ctx.createMediaStreamDestination();
          this.masterGain.connect(dest);

          const audioEl = document.createElement('audio');
          audioEl.setAttribute('playsinline', 'true');
          audioEl.loop = true;
          audioEl.srcObject = dest.stream;
          audioEl.volume = 1;
          this.streamAudioEl = audioEl;
          this.usingStreamBridge = true;
        } catch {
          this.masterGain.connect(this.ctx.destination);
          this.usingStreamBridge = false;
        }
      } else {
        this.masterGain.connect(this.ctx.destination);
        this.usingStreamBridge = false;
      }

      this.registerMediaSessionHandlers();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (this.usingStreamBridge && this.streamAudioEl && this.streamAudioEl.paused) {
      void this.streamAudioEl.play().catch(() => {
        // Fallback to direct ctx.destination if stream playback is blocked
        if (this.ctx && this.masterGain) {
          try {
            this.masterGain.connect(this.ctx.destination);
            this.usingStreamBridge = false;
          } catch {
            /* noop */
          }
        }
      });
    }

    return this.ctx;
  }

  private registerMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (!this.isPlaying) this.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (this.isPlaying) this.pause();
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        this.pause();
      });
    } catch {
      /* ignore unsupported media session handlers */
    }
  }

  private updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const artworkUrl = new URL('./icons/icon-512.png', window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.activePresetName,
        artist: 'REBORN AMBIENT',
        album: 'Фоновый микшер рассвета',
        artwork: [
          { src: artworkUrl, sizes: '512x512', type: 'image/png' },
        ],
      });
      navigator.mediaSession.playbackState = this.isPlaying ? 'playing' : 'paused';
    } catch {
      /* ignore mediaSession errors */
    }
  }

  play() {
    this.ensurePipeline();
    const hasAny = Object.values(this.volumes).some((v) => v > 0.01);
    if (!hasAny) {
      this.applyPreset(BUILTIN_PRESETS[0]);
      return;
    }
    this.isPlaying = true;
    this.syncAllLayers();
    this.updateMediaSession();
    this.emit();
  }

  pause() {
    this.isPlaying = false;
    this.syncAllLayers();
    if (this.streamAudioEl && !this.streamAudioEl.paused) {
      this.streamAudioEl.pause();
    }
    this.updateMediaSession();
    this.emit();
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
    this.emit();
  }

  setLayerVolume(id: SoundLayerId, vol: number) {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volumes[id] = clamped;
    this.activePresetName = 'Свой микс';
    if (clamped > 0 && !this.isPlaying) {
      this.ensurePipeline();
      this.isPlaying = true;
    }
    this.syncLayer(id);
    this.updateMediaSession();
    this.emit();
  }

  applyPreset(preset: AmbientPreset) {
    this.ensurePipeline();
    for (const layer of SOUND_LAYERS) {
      this.volumes[layer.id] = preset.volumes[layer.id] ?? 0;
    }
    this.activePresetName = preset.name;
    this.isPlaying = true;
    this.syncAllLayers();
    this.updateMediaSession();
    this.emit();
  }

  resetAll() {
    for (const layer of SOUND_LAYERS) {
      this.volumes[layer.id] = 0;
    }
    this.activePresetName = 'Свой микс';
    this.pause();
  }

  setSleepTimer(minutes: number | null) {
    if (this.sleepTimerId) {
      window.clearInterval(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    if (!minutes || minutes <= 0) {
      this.sleepEndAt = null;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.1);
      }
      this.emit();
      return;
    }

    this.sleepEndAt = Date.now() + minutes * 60 * 1000;
    this.sleepTimerId = window.setInterval(() => {
      if (!this.sleepEndAt) return;
      const remMs = this.sleepEndAt - Date.now();
      if (remMs <= 0) {
        this.sleepEndAt = null;
        if (this.sleepTimerId) {
          window.clearInterval(this.sleepTimerId);
          this.sleepTimerId = null;
        }
        this.pause();
        if (this.masterGain && this.ctx) {
          this.masterGain.gain.value = this.masterVolume;
        }
        return;
      }

      // Smooth 10-second fade out right before stopping
      if (remMs < 10000 && this.masterGain && this.ctx && this.isPlaying) {
        const fadeFactor = Math.max(0.02, remMs / 10000);
        this.masterGain.gain.setTargetAtTime(
          this.masterVolume * fadeFactor,
          this.ctx.currentTime,
          0.2
        );
      }
      this.listeners.forEach((fn) => fn());
    }, 1000);
    this.emit();
  }

  private syncAllLayers() {
    for (const layer of SOUND_LAYERS) {
      this.syncLayer(layer.id);
    }
  }

  private syncLayer(id: SoundLayerId) {
    const def = SOUND_LAYERS.find((l) => l.id === id);
    if (!def) return;
    const vol = this.volumes[id] ?? 0;
    const shouldPlay = this.isPlaying && vol > 0.005;
    const active = this.activeNodes.get(id);

    if (!shouldPlay) {
      if (active) {
        active.stop();
        this.activeNodes.delete(id);
      }
      return;
    }

    const ctx = this.ensurePipeline();
    if (active) {
      const scale = def.kind === 'procedural' ? 0.45 : 1.0;
      active.gain.gain.setTargetAtTime(vol * scale, ctx.currentTime, 0.08);
      return;
    }

    if (def.kind === 'file' && def.src) {
      void this.startBufferLayer(id, def.src);
    } else {
      const node = this.createProceduralLayer(id, vol);
      this.activeNodes.set(id, node);
    }
  }

  private async loadAudioBuffer(id: SoundLayerId, src: string): Promise<AudioBuffer | null> {
    const cached = this.decodedBuffers.get(id);
    if (cached) return cached;

    const existingPromise = this.loadingBuffers.get(id);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      try {
        const ctx = this.ensurePipeline();
        const res = await fetch(src);
        const arr = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(arr);
        this.decodedBuffers.set(id, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(id);
      }
    })();

    this.loadingBuffers.set(id, promise);
    return promise;
  }

  private async startBufferLayer(id: SoundLayerId, src: string) {
    const buf = await this.loadAudioBuffer(id, src);
    if (!buf) return;

    const currentVol = this.volumes[id] ?? 0;
    if (!this.isPlaying || currentVol <= 0.005 || this.activeNodes.has(id)) return;

    const ctx = this.ensurePipeline();
    const gain = ctx.createGain();
    gain.gain.value = currentVol;
    gain.connect(this.masterGain!);

    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    source.connect(gain);
    source.start(0);

    this.activeNodes.set(id, {
      gain,
      stop: () => {
        try {
          source.stop();
          source.disconnect();
        } catch {
          /* noop */
        }
        gain.disconnect();
      },
    });
  }

  private createProceduralLayer(id: SoundLayerId, initialVol: number): ActiveNode {
    const ctx = this.ensurePipeline();
    const layerGain = ctx.createGain();
    layerGain.gain.value = initialVol * 0.45;
    layerGain.connect(this.masterGain!);

    if (id === 'dawn_drone') {
      const freqs = [73.42, 110.0, 146.83, 220.0];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.connect(layerGain);

      const oscs: OscillatorNode[] = freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = (idx - 1.5) * 4;
        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.28 : 0.14;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        return osc;
      });

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.07;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();

      return {
        gain: layerGain,
        stop: () => {
          oscs.forEach((o) => {
            try {
              o.stop();
              o.disconnect();
            } catch {
              /* noop */
            }
          });
          try {
            lfo.stop();
            lfo.disconnect();
          } catch {
            /* noop */
          }
          layerGain.disconnect();
        },
      };
    }

    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (id === 'white_noise') {
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.35;
      }
    } else if (id === 'pink_noise') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.153852;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 1.8;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(layerGain);
    src.start();

    return {
      gain: layerGain,
      stop: () => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          /* noop */
        }
        layerGain.disconnect();
      },
    };
  }
}

export const mobileAudio = new MobileAmbientEngine();
