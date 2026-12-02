import type { PresetKey } from '../templates/presets';

export type BgmTrackId = PresetKey;

export interface BgmTrackMeta {
  id: BgmTrackId;
  label: string;
  title: string;
  src: string;
}

export interface BgmSnapshot {
  playing: boolean;
  awaitingGesture: boolean;
  track: BgmTrackId;
  autoSync: boolean;
  volume: number;
}

export const BGM_TRACKS: readonly BgmTrackMeta[] = [
  {
    id: 'forest',
    label: 'Forest',
    title: 'Mossy Forest Jar — Felt Piano & Kalimba',
    src: '/audio/forest.mp3',
  },
  {
    id: 'nook',
    label: 'Nook',
    title: 'Mushroom Nook — Bioluminescent Celesta',
    src: '/audio/nook.mp3',
  },
  {
    id: 'jungle',
    label: 'Jungle',
    title: 'Trophic Jungle — Misty Flute & Rhodes',
    src: '/audio/jungle.mp3',
  },
];

const TRACK_MAP: Record<BgmTrackId, BgmTrackMeta> = {
  forest: BGM_TRACKS[0],
  nook: BGM_TRACKS[1],
  jungle: BGM_TRACKS[2],
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function easeCosine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

export class AmbientBgm {
  private readonly decks: [HTMLAudioElement, HTMLAudioElement];
  private activeDeck = 0;
  private track: BgmTrackId = 'forest';
  private presetTrack: PresetKey = 'forest';
  private autoSync = true;
  private volume = 0.35;
  private desired = true;
  private playing = false;
  private awaitingGesture = false;
  private rafId: number | null = null;
  private transitionSeq = 0;
  private gestureAttached = false;
  private readonly onChange?: (snap: BgmSnapshot) => void;

  private readonly onGesture = (event: Event): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('[data-bgm-toggle]')
    ) {
      return;
    }
    if (this.desired && !this.playing) {
      void this.switchToTrack(this.track, 900, true);
    } else {
      this.detachGestureUnlock();
    }
  };

  constructor(onChange?: (snap: BgmSnapshot) => void) {
    this.onChange = onChange;
    this.decks = [this.makeDeck(), this.makeDeck()];
    this.attachGestureUnlock();
  }

  public snapshot(): BgmSnapshot {
    return {
      playing: this.playing,
      awaitingGesture: this.awaitingGesture,
      track: this.track,
      autoSync: this.autoSync,
      volume: this.volume,
    };
  }

  public start(): void {
    this.desired = true;
    void this.switchToTrack(this.track, 900, true);
  }

  public toggle(): void {
    if (this.playing) {
      this.desired = false;
      this.awaitingGesture = false;
      this.fadeOutAndPause(420);
      return;
    }
    this.desired = true;
    this.awaitingGesture = false;
    void this.switchToTrack(this.track, 650, true);
  }

  public syncPreset(preset: PresetKey): void {
    this.presetTrack = preset;
    if (!this.autoSync) return;
    if (this.playing) {
      void this.switchToTrack(preset, 1200, true);
    } else {
      this.track = preset;
      this.emit();
    }
  }

  public selectTrack(track: BgmTrackId): void {
    this.autoSync = false;
    this.desired = true;
    this.awaitingGesture = false;
    void this.switchToTrack(track, 1100, true);
  }

  public toggleAutoSync(): void {
    this.setAutoSync(!this.autoSync);
  }

  public setAutoSync(enabled: boolean): void {
    this.autoSync = enabled;
    if (enabled && this.presetTrack !== this.track) {
      if (this.playing) {
        void this.switchToTrack(this.presetTrack, 1100, true);
      } else {
        this.track = this.presetTrack;
        this.emit();
      }
      return;
    }
    this.emit();
  }

  public setVolume(value: number): void {
    this.volume = clamp01(value);
    if (this.playing && this.rafId === null) {
      this.decks[this.activeDeck].volume = this.volume;
    }
    if (!this.playing && this.volume > 0 && this.desired) {
      void this.switchToTrack(this.track, 500, true);
    }
    this.emit();
  }

  public dispose(): void {
    this.cancelFade();
    this.detachGestureUnlock();
    for (const deck of this.decks) {
      deck.pause();
      deck.removeAttribute('src');
      deck.load();
    }
  }

  private makeDeck(): HTMLAudioElement {
    const audio = new Audio();
    audio.loop = true;
    audio.preload = 'metadata';
    audio.volume = 0;
    return audio;
  }

  private emit(): void {
    this.onChange?.(this.snapshot());
  }

  private attachGestureUnlock(): void {
    if (this.gestureAttached || typeof document === 'undefined') return;
    this.gestureAttached = true;
    document.addEventListener('pointerdown', this.onGesture, { passive: true });
    document.addEventListener('keydown', this.onGesture, { passive: true });
  }

  private detachGestureUnlock(): void {
    if (!this.gestureAttached || typeof document === 'undefined') return;
    this.gestureAttached = false;
    document.removeEventListener('pointerdown', this.onGesture);
    document.removeEventListener('keydown', this.onGesture);
  }

  private cancelFade(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private fadeOutAndPause(durationMs: number): void {
    const seq = ++this.transitionSeq;
    this.cancelFade();
    const outDeck = this.decks[this.activeDeck];
    const startVol = outDeck.volume;
    this.playing = false;
    this.emit();

    if (durationMs <= 0 || startVol <= 0.001) {
      outDeck.volume = 0;
      outDeck.pause();
      return;
    }

    const t0 = performance.now();
    const tick = (now: number) => {
      if (seq !== this.transitionSeq) return;
      const p = clamp01((now - t0) / durationMs);
      outDeck.volume = clamp01(startVol * (1 - easeCosine(p)));
      if (p < 1) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
        outDeck.volume = 0;
        outDeck.pause();
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private async switchToTrack(
    nextTrack: BgmTrackId,
    fadeMs: number,
    forcePlay: boolean,
  ): Promise<void> {
    const seq = ++this.transitionSeq;
    const sameTrack = this.track === nextTrack;
    this.track = nextTrack;
    this.emit();

    if (sameTrack && this.playing) {
      return;
    }

    if (!forcePlay && !this.playing) {
      return;
    }

    const meta = TRACK_MAP[nextTrack];
    const prevIdx = this.activeDeck;
    const nextIdx = prevIdx === 0 ? 1 : 0;
    const outDeck = this.decks[prevIdx];
    const inDeck = this.decks[nextIdx];

    const outStartVol = this.playing ? outDeck.volume : 0;

    inDeck.pause();
    inDeck.src = meta.src;
    inDeck.loop = true;
    inDeck.currentTime = 0;
    inDeck.volume = 0;

    try {
      await inDeck.play();
    } catch {
      if (seq !== this.transitionSeq) return;
      inDeck.pause();
      if (!this.playing) {
        this.awaitingGesture = true;
        this.attachGestureUnlock();
      }
      this.emit();
      return;
    }

    if (seq !== this.transitionSeq) {
      inDeck.pause();
      return;
    }

    this.activeDeck = nextIdx;
    this.playing = true;
    this.awaitingGesture = false;
    this.detachGestureUnlock();
    this.emit();

    this.cancelFade();
    const t0 = performance.now();
    const tick = (now: number) => {
      if (seq !== this.transitionSeq) return;
      const p = fadeMs > 0 ? clamp01((now - t0) / fadeMs) : 1;
      const eased = easeCosine(p);
      inDeck.volume = clamp01(this.volume * eased);
      if (outStartVol > 0) {
        outDeck.volume = clamp01(outStartVol * (1 - eased));
      }
      if (p < 1) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
        inDeck.volume = this.volume;
        outDeck.volume = 0;
        if (!outDeck.paused) {
          outDeck.pause();
          outDeck.currentTime = 0;
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
