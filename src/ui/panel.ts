import type { Agent, Species, State } from '../agents/fauna';
import { diagnoseWorld } from '../core/simulation';
import type { EcoMode, LidState, LightMode, World } from '../core/world';
import { Mat, materials } from '../materials/registry';
import './style.css';

import { BGM_TRACKS, type BgmSnapshot, type BgmTrackId } from '../audio/bgm';
import { presets, type PresetKey } from '../templates/presets';
export type SpeedValue = 0 | 1 | 5;
export type ToolId = 'inspect' | 'water' | 'soil' | 'seed' | 'spore' | Species;

export interface InspectCell {
  x: number;
  y: number;
  z: number;
  agent?: Agent;
}

export interface PanelActions {
  preset: (key: PresetKey) => void;
  speed: (s: SpeedValue) => void;
  tool: (t: ToolId) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  bgmToggle: () => void;
  bgmTrack: (track: BgmTrackId) => void;
  bgmAutoSync: () => void;
  bgmVolume: (volume: number) => void;
  ecoMode: (mode: EcoMode) => void;
  lid: (state: LidState) => void;
  lightMode: (mode: LightMode) => void;
}

type MetricKey = 'humidity' | 'o2' | 'co2' | 'light';
type TrophicGroup = 'detritivores' | 'herbivores' | 'predators';

interface SparkNodes {
  valueEl: HTMLElement;
  lineEl: SVGPathElement;
  areaEl: SVGPathElement;
  dotEl: SVGCircleElement;
}

interface PopRowNodes {
  fillEl: HTMLElement;
  countEl: HTMLElement;
}

const HISTORY_LIMIT = 64;
const SPARK_W = 120;
const SPARK_H = 26;
const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  brand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M5 19h14"/>
    <path d="M7 19v-7a5 5 0 0 1 10 0v7"/>
    <path d="M12 4v2"/>
    <path d="M12 19v-8"/>
    <path d="M12 14c-2.2 0-3.2-1.3-3.2-3 1.8 0 3.2 1 3.2 3Z"/>
    <path d="M12 12.2c2 0 3-1.2 3-2.8-1.6 0-3 .9-3 2.8Z"/>
  </svg>`,
  inspect: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="10.5" cy="10.5" r="6.5"/>
    <path d="m15.5 15.5 4.5 4.5"/>
    <path d="M10.5 7.5v6M7.5 10.5h6"/>
  </svg>`,
  water: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3.5c3.5 4.7 6 8.1 6 11a6 6 0 1 1-12 0c0-2.9 2.5-6.3 6-11Z"/>
    <path d="M9.5 15a2.6 2.6 0 0 0 2.5 2.5"/>
  </svg>`,
  soil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 17.5c2.2-3.5 5-5.5 9-5.5s6.8 2 9 5.5H3Z"/>
    <path d="M8 14.5h.01M12.5 15h.01M15.8 14.3h.01"/>
    <path d="M6 9.5 10.5 5l3 3"/>
  </svg>`,
  seed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 20v-8"/>
    <path d="M12 12c-4 0-6.5-2.3-6.5-6 3.7 0 6.5 2.2 6.5 6Z"/>
    <path d="M12 14c3.6 0 6-2 6-5.5-3.4 0-6 2-6 5.5Z"/>
    <path d="M8 20h8"/>
  </svg>`,
  spore: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M5 13a7 7 0 0 1 14 0H5Z"/>
    <path d="M10 13v5.5a2 2 0 0 0 4 0V13"/>
    <circle cx="6.5" cy="6.5" r="0.7" fill="currentColor" stroke="none"/>
    <circle cx="17.5" cy="5.8" r="0.7" fill="currentColor" stroke="none"/>
    <circle cx="12" cy="3.8" r="0.7" fill="currentColor" stroke="none"/>
  </svg>`,
  isopod: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="12" rx="4.8" ry="6.8"/>
    <path d="M7.6 10h8.8M7.3 12.5h9.4M7.8 15h8.4"/>
    <path d="M9.8 5.6 8 3.5M14.2 5.6 16 3.5"/>
    <path d="M7.2 10.5 5 9.8M16.8 10.5 19 9.8M7.2 14 5 14.7M16.8 14 19 14.7"/>
  </svg>`,
  earthworm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 16.5c1.5-2.5 3.6-2.5 5 0s3.6 2.5 5 0 3.5-2.5 5-5.5"/>
    <path d="M7.8 13.7l.7 2.2M12.2 17.5l.6-2.2M16.4 13.3l1.7 1.4"/>
  </svg>`,
  aphid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="13.2" rx="3.8" ry="5.2"/>
    <circle cx="12" cy="7" r="2"/>
    <path d="M10.8 5.2 9 3.2M13.2 5.2 15 3.2"/>
    <path d="M8.5 11.2 5.5 10M15.5 11.2 18.5 10M8.2 14 5.2 14.5M15.8 14 18.8 14.5M9.2 16.8 6.8 18.8M14.8 16.8 17.2 18.8"/>
  </svg>`,
  snail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 17.5h14c1.6 0 2.8-.9 3-2.2.2-1.1-.6-1.8-1.6-1.8-1.2 0-2 .8-2.4 1.6"/>
    <circle cx="10.5" cy="12" r="5"/>
    <path d="M10.5 12a1.8 1.8 0 1 1 1.8-1.8c0 1.7-1.4 2.8-2.8 2.8"/>
    <path d="M18.6 13.6 19.6 10.5M20 14l1.5-2.2"/>
  </svg>`,
  spider: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="8.5" r="2.2"/>
    <ellipse cx="12" cy="14.5" rx="3.4" ry="4"/>
    <path d="M9.8 8.2 6.2 5.5 4.2 7.2M14.2 8.2 17.8 5.5 19.8 7.2"/>
    <path d="M9.4 10.2 5.4 10 3.6 12.2M14.6 10.2 18.6 10 20.4 12.2"/>
    <path d="M8.8 13 5.2 14.2 4 16.8M15.2 13 18.8 14.2 20 16.8"/>
    <path d="M9.4 16.2 6.8 18.8 6 20.8M14.6 16.2 17.2 18.8 18 20.8"/>
  </svg>`,
  frog: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="8.5" cy="7.5" r="1.8"/>
    <circle cx="15.5" cy="7.5" r="1.8"/>
    <path d="M6.8 8.6C5.6 10 5.5 12 6.5 13.8c1.1 2 3.2 3.2 5.5 3.2s4.4-1.2 5.5-3.2c1-1.8.9-3.8-.3-5.2"/>
    <path d="M10.3 7.5h3.4"/>
    <path d="M6.5 13.5 4 15.5l1.5 3h3M17.5 13.5 20 15.5l-1.5 3h-3"/>
    <path d="M9.5 17v2.2M14.5 17v2.2"/>
  </svg>`,
  pause: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    <path d="M5.5 3.5v9M10.5 3.5v9"/>
  </svg>`,
  play: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
    <path d="M5 3.5 12.5 8 5 12.5V3.5Z"/>
  </svg>`,
  fast: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
    <path d="M2.5 4 8 8l-5.5 4V4ZM8.5 4 14 8l-5.5 4V4Z"/>
  </svg>`,
  zoomOut: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
    <circle cx="9" cy="9" r="5.5"/>
    <path d="M6.8 9h4.4M13.2 13.2 17 17"/>
  </svg>`,
  zoomIn: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
    <circle cx="9" cy="9" r="5.5"/>
    <path d="M6.8 9h4.4M9 6.8v4.4M13.2 13.2 17 17"/>
  </svg>`,
  reset: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 10a5.5 5.5 0 1 1 1.6 3.9"/>
    <path d="M4.5 6.2V10h3.8"/>
  </svg>`,
  audioOn: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 8.2h2.8l3.7-3.2v10l-3.7-3.2H3.5V8.2Z"/>
    <path d="M13 7.3a4 4 0 0 1 0 5.4"/>
    <path d="M15.3 5.2a6.8 6.8 0 0 1 0 9.6"/>
  </svg>`,
  audioOff: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 8.2h2.8l3.7-3.2v10l-3.7-3.2H3.5V8.2Z"/>
    <path d="m13 7.5 4 5M17 7.5l-4 5"/>
  </svg>`,
} as const;

interface ToolDef {
  id: ToolId;
  label: string;
  ariaLabel: string;
  hint: string;
}

const FIELD_TOOLS: ReadonlyArray<ToolDef> = [
  { id: 'inspect', label: 'Inspect', ariaLabel: 'Inspect voxel or creature', hint: 'Hover or click any voxel or creature to inspect' },
  { id: 'water', label: 'Water', ariaLabel: 'Add water', hint: 'Click to mist or add water droplets' },
  { id: 'soil', label: 'Soil', ariaLabel: 'Add soil', hint: 'Click to deposit nutrient-rich soil' },
  { id: 'seed', label: 'Seed', ariaLabel: 'Plant seed', hint: 'Click on soil to plant botanical sprouts' },
  { id: 'spore', label: 'Spore', ariaLabel: 'Inoculate spore', hint: 'Click on damp substrate to inoculate mycelium' },
];

const FAUNA_TOOLS: ReadonlyArray<ToolDef> = [
  { id: 'isopod', label: 'Isopod', ariaLabel: 'Spawn isopod', hint: 'Click to introduce a detritivore isopod' },
  { id: 'earthworm', label: 'Earthworm', ariaLabel: 'Spawn earthworm', hint: 'Click to introduce a burrowing earthworm' },
  { id: 'aphid', label: 'Aphid', ariaLabel: 'Spawn aphid', hint: 'Click to introduce a foliage-grazing aphid' },
  { id: 'snail', label: 'Snail', ariaLabel: 'Spawn snail', hint: 'Click to introduce a grazing snail' },
  { id: 'spider', label: 'Spider', ariaLabel: 'Spawn spider', hint: 'Click to introduce a predatory spider' },
  { id: 'frog', label: 'Frog', ariaLabel: 'Spawn frog', hint: 'Click to introduce a predatory frog' },
];

const ALL_TOOLS: ReadonlyArray<ToolDef> = [...FIELD_TOOLS, ...FAUNA_TOOLS];

const SPECIES_META: Record<
  Species,
  { label: string; plural: string; role: string; group: TrophicGroup; color: string }
> = {
  isopod: { label: 'Isopod', plural: 'Isopods', role: 'Detritivore', group: 'detritivores', color: '#6b736c' },
  earthworm: { label: 'Earthworm', plural: 'Earthworms', role: 'Detritivore', group: 'detritivores', color: '#9e695c' },
  aphid: { label: 'Aphid', plural: 'Aphids', role: 'Herbivore', group: 'herbivores', color: '#5f9446' },
  snail: { label: 'Snail', plural: 'Snails', role: 'Herbivore', group: 'herbivores', color: '#9c7d54' },
  spider: { label: 'Spider', plural: 'Spiders', role: 'Predator', group: 'predators', color: '#5b4a42' },
  frog: { label: 'Frog', plural: 'Frogs', role: 'Predator', group: 'predators', color: '#39784a' },
};

const TROPHIC_GROUPS: ReadonlyArray<{
  key: TrophicGroup;
  label: string;
  species: readonly Species[];
}> = [
  { key: 'detritivores', label: 'Detritivores', species: ['isopod', 'earthworm'] },
  { key: 'herbivores', label: 'Herbivores', species: ['aphid', 'snail'] },
  { key: 'predators', label: 'Predators', species: ['spider', 'frog'] },
];

const FLORA_ROWS: ReadonlyArray<{
  key: string;
  label: string;
  mats: readonly Mat[];
  swatchMat: Mat;
}> = [
  { key: 'foliage', label: 'Foliage', mats: [Mat.Leaf, Mat.Stem], swatchMat: Mat.Leaf },
  { key: 'moss', label: 'Moss', mats: [Mat.Moss], swatchMat: Mat.Moss },
  { key: 'mycelium', label: 'Mycelium', mats: [Mat.Mycelium], swatchMat: Mat.Mycelium },
  { key: 'mushroom', label: 'Mushrooms', mats: [Mat.Mushroom], swatchMat: Mat.Mushroom },
  { key: 'roots', label: 'Roots', mats: [Mat.Root], swatchMat: Mat.Root },
  { key: 'organic', label: 'Detritus', mats: [Mat.OrganicMatter], swatchMat: Mat.OrganicMatter },
];

const STATE_LABELS: Record<State, string> = {
  idle: 'Idle',
  foraging: 'Foraging',
  hunting: 'Hunting',
  fleeing: 'Fleeing',
  resting: 'Resting',
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function hexColor(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function formatCo2(fraction: number): string {
  const safe = Math.max(0, Number.isFinite(fraction) ? fraction : 0);
  if (safe < 0.01) {
    return `${Math.round(safe * 1_000_000)} ppm`;
  }
  return `${(safe * 100).toFixed(2)}%`;
}

function formatLightPhase(light: number): string {
  if (light >= 0.65) return 'Daylight';
  if (light >= 0.25) return 'Twilight';
  return 'Night';
}

function formatAgentState(
  agent: Agent,
  world: World,
): { label: string; tone: 'active' | 'satiated' | 'low' | 'dead' } {
  if (!agent.alive) {
    return { label: 'Deceased', tone: 'dead' };
  }
  if (agent.digestion > 0) {
    return { label: 'Satiated (digesting)', tone: 'satiated' };
  }
  let label: string;
  if (agent.state === 'resting' && agent.kind === 'isopod') {
    label = 'Curled up';
  } else if (agent.state === 'resting' && agent.kind === 'snail') {
    label = 'In shell (dormant)';
  } else if (agent.kind === 'earthworm' && world.get(agent.x, agent.y, agent.z) === Mat.Air) {
    // A worm above the soil line surfaced from a flooded burrow and is exposed.
    label = 'Surfaced (exposed)';
  } else {
    label = STATE_LABELS[agent.state];
  }
  const lowEnergy = agent.energy / agent.maxEnergy < 0.25;
  return { label, tone: lowEnergy ? 'low' : 'active' };
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

export class Panel {
  public readonly viewport: HTMLElement;

  private readonly actions: PanelActions;
  private activePreset: PresetKey = 'forest';
  private activeSpeed: SpeedValue = 1;
  private activeTool: ToolId = 'inspect';
  private activeEcoMode: EcoMode = 'wild';
  private activeLid: LidState = 'closed';
  private activeLightMode: LightMode = 'cycle';

  private readonly presetTitleEl: HTMLElement;
  private readonly gridLabel: HTMLElement;
  private readonly speedButtons = new Map<SpeedValue, HTMLButtonElement>();
  private readonly ecoButtons = new Map<EcoMode, HTMLButtonElement>();
  private readonly lidBtn: HTMLButtonElement;
  private readonly lightButtons = new Map<LightMode, HTMLButtonElement>();
  private readonly toolButtons = new Map<ToolId, HTMLButtonElement>();

  private readonly bgmToggleBtn: HTMLButtonElement;
  private readonly bgmAutoBtn: HTMLButtonElement;
  private readonly bgmTrackButtons = new Map<BgmTrackId, HTMLButtonElement>();
  private readonly bgmVolInput: HTMLInputElement;

  private readonly liveIndicatorEl: HTMLElement;
  private readonly liveLabelEl: HTMLElement;
  private readonly liveTicksEl: HTMLElement;
  private readonly orbitHintEl: HTMLElement;
  private readonly atmoPhaseEl: HTMLElement;

  private readonly sparkNodes: Record<MetricKey, SparkNodes>;
  private readonly popRows = new Map<string, PopRowNodes>();
  private readonly trophicCountEls = new Map<TrophicGroup, HTMLElement>();
  private readonly speciesCountEls = new Map<Species, HTMLElement>();
  private readonly birthsCountEl: HTMLElement;
  private readonly predationsCountEl: HTMLElement;
  private readonly ecoDiagBadgeEl: HTMLElement;
  private readonly feedEl: HTMLElement;
  private feedWorld: World | null = null;
  private feedAgents = new Set<Agent>();
  private feedPredations = 0;
  private feedShownAt = 0;
  private readonly totalBiomassEl: HTMLElement;

  private readonly inspectorTitleEl: HTMLElement;
  private readonly inspectorBodyEl: HTMLElement;

  private readonly history: Record<MetricKey, number[]> = {
    humidity: [],
    o2: [],
    co2: [],
    light: [],
  };
  private lastTicks = -1;

  constructor(root: HTMLElement, actions: PanelActions) {
    this.actions = actions;
    root.innerHTML = '';

    const app = createEl('div', 'viv-app');

    // Header
    const header = createEl('header', 'viv-header');
    const brand = createEl('div', 'viv-brand');
    const brandMark = createEl('span', 'viv-brand-mark');
    brandMark.innerHTML = ICONS.brand;
    const brandText = createEl('div', 'viv-brand-text');
    const wordmark = createEl('h1', 'viv-wordmark', 'Vivarium');
    const descriptor = createEl('span', 'viv-descriptor', 'Closed-Jar Ecosystem Sandbox');
    brandText.append(wordmark, descriptor);
    brand.append(brandMark, brandText);

    const headerStatus = createEl('div', 'viv-header-status');

    const bgmBar = createEl('div', 'viv-bgm-bar');
    bgmBar.setAttribute('role', 'region');
    bgmBar.setAttribute('aria-label', 'Ambient sound controls');

    this.bgmToggleBtn = createEl('button', 'viv-bgm-toggle');
    this.bgmToggleBtn.type = 'button';
    this.bgmToggleBtn.dataset.bgmToggle = '1';
    this.bgmToggleBtn.dataset.state = 'ready';
    this.bgmToggleBtn.setAttribute('aria-label', 'Toggle ambient music');
    this.bgmToggleBtn.setAttribute('aria-pressed', 'false');
    this.bgmToggleBtn.innerHTML = ICONS.audioOff;
    this.bgmToggleBtn.addEventListener('click', () => this.actions.bgmToggle());

    this.bgmAutoBtn = createEl('button', 'viv-bgm-pill viv-bgm-auto', 'Auto');
    this.bgmAutoBtn.type = 'button';
    this.bgmAutoBtn.title = 'Auto-match ambient BGM to habitat preset';
    this.bgmAutoBtn.setAttribute('aria-pressed', 'true');
    this.bgmAutoBtn.addEventListener('click', () => this.actions.bgmAutoSync());

    const bgmTracks = createEl('div', 'viv-bgm-tracks');
    bgmTracks.setAttribute('role', 'group');
    bgmTracks.setAttribute('aria-label', 'Ambient BGM track');
    for (const meta of BGM_TRACKS) {
      const btn = createEl('button', 'viv-bgm-pill', meta.label);
      btn.type = 'button';
      btn.title = meta.title;
      btn.setAttribute('aria-pressed', String(meta.id === this.activePreset));
      btn.addEventListener('click', () => this.actions.bgmTrack(meta.id));
      this.bgmTrackButtons.set(meta.id, btn);
      bgmTracks.append(btn);
    }

    const bgmVolWrap = createEl('label', 'viv-bgm-vol');
    bgmVolWrap.title = 'Ambient music volume';
    this.bgmVolInput = createEl('input', 'viv-bgm-slider');
    this.bgmVolInput.type = 'range';
    this.bgmVolInput.min = '0';
    this.bgmVolInput.max = '100';
    this.bgmVolInput.value = '35';
    this.bgmVolInput.setAttribute('aria-label', 'Ambient music volume');
    this.bgmVolInput.addEventListener('input', () => {
      this.actions.bgmVolume(Number(this.bgmVolInput.value) / 100);
    });
    bgmVolWrap.append(this.bgmVolInput);

    bgmBar.append(this.bgmToggleBtn, this.bgmAutoBtn, bgmTracks, bgmVolWrap);

    this.liveIndicatorEl = createEl('div', 'viv-live-indicator');
    this.liveIndicatorEl.dataset.state = 'running';
    const liveDot = createEl('span', 'viv-live-dot');
    this.liveLabelEl = createEl('span', 'viv-live-label', 'Live · 1×');
    this.liveTicksEl = createEl('span', 'viv-live-ticks', 't = 0');
    this.liveIndicatorEl.append(liveDot, this.liveLabelEl, this.liveTicksEl);
    headerStatus.append(bgmBar, this.liveIndicatorEl);
    header.append(brand, headerStatus);

    // Main Workspace
    const main = createEl('div', 'viv-main');

    // Left Stage
    const stage = createEl('section', 'viv-stage');
    stage.setAttribute('aria-label', 'Terrarium viewport');

    const stageBar = createEl('div', 'viv-stage-bar');
    const specimenHeading = createEl('div', 'viv-specimen-heading');
    this.presetTitleEl = createEl('h2', 'viv-preset-title', presets[this.activePreset].name);
    this.gridLabel = createEl('span', 'viv-grid-label');
    specimenHeading.append(this.presetTitleEl, this.gridLabel);

    const presetSelector = createEl('label', 'viv-preset-selector');
    presetSelector.append(createEl('span', '', 'Habitat'));
    const select = createEl('select');
    select.setAttribute('aria-label', 'Terrarium preset');
    for (const [key, preset] of Object.entries(presets)) {
      const option = createEl('option', '', preset.label);
      option.value = key;
      select.append(option);
    }
    select.value = this.activePreset;
    select.addEventListener('change', () => this.selectPreset(select.value as PresetKey));
    presetSelector.append(select);
    stageBar.append(specimenHeading, presetSelector);

    const viewportFrame = createEl('div', 'viv-viewport-frame');
    this.viewport = createEl('div', 'viv-viewport');

    const stageOverlay = createEl('div', 'viv-stage-overlay');
    this.orbitHintEl = createEl(
      'div',
      'viv-orbit-hint',
      'Drag to orbit · Scroll to zoom · Hover to inspect',
    );

    const cameraControls = createEl('div', 'viv-camera-controls');
    cameraControls.setAttribute('role', 'group');
    cameraControls.setAttribute('aria-label', 'Camera controls');

    const zoomOutBtn = this.makeIconButton(ICONS.zoomOut, 'Zoom out', () => this.actions.zoom(0.82));
    const zoomInBtn = this.makeIconButton(ICONS.zoomIn, 'Zoom in', () => this.actions.zoom(1.22));
    const resetBtn = this.makeIconButton(ICONS.reset, 'Reset camera view', () => this.actions.reset());
    cameraControls.append(zoomOutBtn, zoomInBtn, resetBtn);

    stageOverlay.append(this.orbitHintEl, cameraControls);
    viewportFrame.append(this.viewport, stageOverlay);
    stage.append(stageBar, viewportFrame);

    // Right Sidebar
    const sidebar = createEl('aside', 'viv-sidebar');
    sidebar.setAttribute('aria-label', 'Instrument dashboard');

    // Section 1: Controls & Field Tools
    const toolsSection = createEl('section', 'viv-section');
    const toolsHead = createEl('div', 'viv-section-head');
    const ecoGroup = createEl('div', 'viv-eco-mode-group');
    ecoGroup.setAttribute('role', 'group');
    ecoGroup.setAttribute('aria-label', 'Ecosystem rules');
    const ecoDefs: ReadonlyArray<{ mode: EcoMode; label: string; title: string }> = [
      { mode: 'wild', label: '🔥 Wild', title: 'Wild: realistic ecological collapse, no extinction shields' },
      { mode: 'gentle', label: '🌿 Gentle', title: 'Gentle: buffered stress & prey protection' },
    ];
    ecoDefs.forEach(({ mode, label, title }) => {
      const btn = createEl('button', 'viv-eco-mode-btn', label);
      btn.type = 'button';
      btn.title = title;
      btn.dataset.ecoMode = mode;
      btn.setAttribute('aria-pressed', String(mode === this.activeEcoMode));
      btn.addEventListener('click', () => this.selectEcoMode(mode));
      this.ecoButtons.set(mode, btn);
      ecoGroup.append(btn);
    });
    toolsHead.append(
      createEl('h3', 'viv-section-title', 'Field Controls'),
      ecoGroup,
    );

    const speedGroup = createEl('div', 'viv-speed-group');
    speedGroup.setAttribute('role', 'group');
    speedGroup.setAttribute('aria-label', 'Simulation speed');
    const speedDefs: ReadonlyArray<{ value: SpeedValue; label: string; icon: string }> = [
      { value: 0, label: 'Pause', icon: ICONS.pause },
      { value: 1, label: '1×', icon: ICONS.play },
      { value: 5, label: '5×', icon: ICONS.fast },
    ];
    speedDefs.forEach(({ value, label, icon }) => {
      const btn = createEl('button', 'viv-speed-btn');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(value === this.activeSpeed));
      btn.innerHTML = `${icon}<span>${label}</span>`;
      btn.addEventListener('click', () => this.selectSpeed(value));
      this.speedButtons.set(value, btn);
      speedGroup.append(btn);
    });

    const buildToolButton = ({ id, label, ariaLabel, hint }: ToolDef): HTMLButtonElement => {
      const btn = createEl('button', 'viv-tool-btn');
      btn.type = 'button';
      btn.title = hint;
      btn.setAttribute('aria-label', ariaLabel);
      btn.setAttribute('aria-pressed', String(id === this.activeTool));
      btn.innerHTML = `${ICONS[id]}<span class="viv-tool-label">${label}</span>`;
      btn.addEventListener('click', () => this.selectTool(id));
      this.toolButtons.set(id, btn);
      return btn;
    };

    const fieldGrid = createEl('div', 'viv-tool-grid viv-tool-grid-field');
    fieldGrid.setAttribute('role', 'group');
    fieldGrid.setAttribute('aria-label', 'Field tools');
    FIELD_TOOLS.forEach((def) => fieldGrid.append(buildToolButton(def)));

    const faunaSubhead = createEl('div', 'viv-tool-subhead', 'Introduce Fauna');
    const faunaGrid = createEl('div', 'viv-tool-grid viv-tool-grid-fauna');
    faunaGrid.setAttribute('role', 'group');
    faunaGrid.setAttribute('aria-label', 'Fauna spawn tools');
    FAUNA_TOOLS.forEach((def) => faunaGrid.append(buildToolButton(def)));

    const envStrip = createEl('div', 'viv-env-strip');
    this.lidBtn = createEl('button', 'viv-lid-btn', 'Lid: Closed');
    this.lidBtn.type = 'button';
    this.lidBtn.title = 'Toggle jar lid ventilation (open dries & vents O2/CO2)';
    this.lidBtn.setAttribute('aria-label', 'Toggle lid ventilation');
    this.lidBtn.setAttribute('aria-pressed', 'false');
    this.lidBtn.addEventListener('click', () => this.toggleLid());

    const lightGroup = createEl('div', 'viv-light-group');
    lightGroup.setAttribute('role', 'group');
    lightGroup.setAttribute('aria-label', 'Lighting mode');
    const lightDefs: ReadonlyArray<{ mode: LightMode; label: string; aria: string }> = [
      { mode: 'cycle', label: 'Cycle', aria: 'Light cycle' },
      { mode: 'on', label: 'On', aria: 'Light on' },
      { mode: 'dark', label: 'Dark', aria: 'Light dark' },
    ];
    lightDefs.forEach(({ mode, label, aria }) => {
      const btn = createEl('button', 'viv-light-btn', label);
      btn.type = 'button';
      btn.setAttribute('aria-label', aria);
      btn.setAttribute('aria-pressed', String(mode === this.activeLightMode));
      btn.addEventListener('click', () => this.selectLightMode(mode));
      this.lightButtons.set(mode, btn);
      lightGroup.append(btn);
    });
    envStrip.append(this.lidBtn, lightGroup);

    toolsSection.append(toolsHead, speedGroup, envStrip, fieldGrid, faunaSubhead, faunaGrid);

    // Section 2: Atmosphere
    const atmoSection = createEl('section', 'viv-section');
    const atmoHead = createEl('div', 'viv-section-head');
    this.atmoPhaseEl = createEl('span', 'viv-section-meta', 'Daylight');
    atmoHead.append(createEl('h3', 'viv-section-title', 'Atmosphere'), this.atmoPhaseEl);

    const atmoGrid = createEl('div', 'viv-atmo-grid');
    this.sparkNodes = {
      humidity: this.buildMetricCard(atmoGrid, 'humidity', 'Humidity', '0%'),
      o2: this.buildMetricCard(atmoGrid, 'o2', 'O₂', '21.0%'),
      co2: this.buildMetricCard(atmoGrid, 'co2', 'CO₂', '400 ppm'),
      light: this.buildMetricCard(atmoGrid, 'light', 'Light', '0%'),
    };
    atmoSection.append(atmoHead, atmoGrid);

    // Section 3: Populations
    const popSection = createEl('section', 'viv-section');
    const popHead = createEl('div', 'viv-section-head');
    this.totalBiomassEl = createEl('span', 'viv-section-meta', '0 voxels');
    const popMetaWrap = createEl('div', 'viv-pop-head-meta');
    this.ecoDiagBadgeEl = createEl('span', 'viv-eco-badge', 'Balanced');
    this.ecoDiagBadgeEl.dataset.tone = 'ok';
    this.ecoDiagBadgeEl.title = 'Live ecological diagnosis';
    popMetaWrap.append(this.ecoDiagBadgeEl, this.totalBiomassEl);
    popHead.append(createEl('h3', 'viv-section-title', 'Populations'), popMetaWrap);

    const popList = createEl('div', 'viv-pop-list');
    FLORA_ROWS.forEach((row) => {
      const color = hexColor(materials[row.swatchMat].color);
      const rowEl = createEl('div', 'viv-pop-row');
      const nameEl = createEl('span', 'viv-pop-name');
      const swatchEl = createEl('span', 'viv-swatch');
      swatchEl.style.backgroundColor = color;
      nameEl.append(swatchEl, document.createTextNode(row.label));

      const track = createEl('div', 'viv-bar-track');
      const fillEl = createEl('div', 'viv-bar-fill');
      fillEl.style.backgroundColor = color;
      track.append(fillEl);

      const countEl = createEl('span', 'viv-pop-count', '0');
      rowEl.append(nameEl, track, countEl);
      popList.append(rowEl);
      this.popRows.set(row.key, { fillEl, countEl });
    });

    const trophicList = createEl('div', 'viv-trophic-list');
    TROPHIC_GROUPS.forEach((group) => {
      const row = createEl('div', 'viv-trophic-row');
      row.dataset.group = group.key;

      const labelWrap = createEl('span', 'viv-trophic-name');
      const dot = createEl('span', 'viv-trophic-dot');
      labelWrap.append(dot, document.createTextNode(group.label));

      const speciesWrap = createEl('div', 'viv-trophic-species');
      group.species.forEach((kind) => {
        const meta = SPECIES_META[kind];
        const chip = createEl('span', 'viv-species-chip');
        chip.title = meta.plural;
        chip.setAttribute('aria-label', meta.plural);
        const iconWrap = createEl('span', 'viv-species-icon');
        iconWrap.innerHTML = ICONS[kind];
        const countEl = createEl('span', 'viv-species-count', '0');
        chip.append(iconWrap, countEl);
        speciesWrap.append(chip);
        this.speciesCountEls.set(kind, countEl);
      });

      const totalEl = createEl('span', 'viv-trophic-total', '0');
      this.trophicCountEls.set(group.key, totalEl);
      row.append(labelWrap, speciesWrap, totalEl);
      trophicList.append(row);
    });

    const ecoStats = createEl('div', 'viv-eco-stats');
    const birthsCard = createEl('div', 'viv-eco-stat');
    birthsCard.append(createEl('span', 'viv-eco-stat-label', 'Births'));
    this.birthsCountEl = createEl('span', 'viv-eco-stat-value', '0');
    birthsCard.append(this.birthsCountEl);

    const predCard = createEl('div', 'viv-eco-stat');
    predCard.append(createEl('span', 'viv-eco-stat-label', 'Predations'));
    this.predationsCountEl = createEl('span', 'viv-eco-stat-value', '0');
    predCard.append(this.predationsCountEl);

    ecoStats.append(birthsCard, predCard);
    this.feedEl = createEl('p', 'viv-eco-feed', 'Watching the food web…');
    this.feedEl.setAttribute('aria-live', 'polite');
    this.feedEl.title = 'Latest ecology event';
    popSection.append(popHead, popList, trophicList, ecoStats, this.feedEl);

    // Section 4: Contextual Inspector
    const inspectSection = createEl('section', 'viv-section');
    const inspectHead = createEl('div', 'viv-section-head');
    this.inspectorTitleEl = createEl('h3', 'viv-section-title', 'Voxel Inspector');
    inspectHead.append(this.inspectorTitleEl);
    this.inspectorBodyEl = createEl('div');
    this.renderInspectorEmpty();
    inspectSection.append(inspectHead, this.inspectorBodyEl);

    sidebar.append(toolsSection, atmoSection, popSection, inspectSection);
    main.append(stage, sidebar);
    app.append(header, main);
    root.append(app);
  }

  public updateBgm(snap: BgmSnapshot): void {
    const activeMeta = BGM_TRACKS.find((t) => t.id === snap.track);
    this.bgmToggleBtn.innerHTML = snap.playing ? ICONS.audioOn : ICONS.audioOff;
    this.bgmToggleBtn.setAttribute('aria-pressed', String(snap.playing));
    this.bgmToggleBtn.dataset.state = snap.playing
      ? 'playing'
      : snap.awaitingGesture
        ? 'ready'
        : 'muted';
    this.bgmToggleBtn.title = snap.playing
      ? `Playing: ${activeMeta?.title ?? snap.track} (click to mute)`
      : snap.awaitingGesture
        ? `Click or interact to play ${activeMeta?.title ?? snap.track}`
        : `Ambient BGM muted (click to play ${activeMeta?.title ?? snap.track})`;
    this.bgmAutoBtn.setAttribute('aria-pressed', String(snap.autoSync));
    this.bgmTrackButtons.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', String(id === snap.track));
    });
    const pct = String(Math.round(snap.volume * 100));
    if (document.activeElement !== this.bgmVolInput && this.bgmVolInput.value !== pct) {
      this.bgmVolInput.value = pct;
    }
  }

  public update(world: World): void {
    this.gridLabel.textContent = world.sx + ' × ' + world.sy + ' × ' + world.sz + ' voxel grid';
    // Tick indicator
    this.liveTicksEl.textContent = `t = ${world.ticks.toLocaleString()}`;

    // Reset sparkline history if simulation was reset
    if (world.ticks < this.lastTicks) {
      this.clearHistory();
    }

    const atm = world.atmosphere;
    const humidity = clamp01(atm.humidity);
    const light = clamp01(atm.light);
    const o2 = Math.max(0, Number.isFinite(atm.o2) ? atm.o2 : 0);
    const co2 = Math.max(0, Number.isFinite(atm.co2) ? atm.co2 : 0);

    const shouldSample = world.ticks !== this.lastTicks || this.history.humidity.length === 0;
    this.lastTicks = world.ticks;

    if (shouldSample) {
      this.pushSample('humidity', humidity);
      this.pushSample('o2', o2);
      this.pushSample('co2', co2);
      this.pushSample('light', light);
    }

    this.atmoPhaseEl.textContent = formatLightPhase(light);

    this.sparkNodes.humidity.valueEl.textContent = `${Math.round(humidity * 100)}%`;
    this.sparkNodes.o2.valueEl.textContent = `${(o2 * 100).toFixed(1)}%`;
    this.sparkNodes.co2.valueEl.textContent = formatCo2(co2);
    this.sparkNodes.light.valueEl.textContent = `${Math.round(light * 100)}%`;

    this.renderSparkline('humidity', 0, 1);
    this.renderSparklineAuto('o2', 0.02, 0, 1);
    this.renderSparklineAuto('co2', 0.0005, 0, 1);
    this.renderSparkline('light', 0, 1);

    // Populations from world.counts and world.agents
    const floraCounts: Array<{ key: string; count: number }> = [];
    let maxCount = 0;
    let totalFlora = 0;

    for (const row of FLORA_ROWS) {
      let sum = 0;
      for (const matId of row.mats) {
        sum += world.counts[matId];
      }
      if (sum > maxCount) maxCount = sum;
      totalFlora += sum;
      floraCounts.push({ key: row.key, count: sum });
    }

    const barScale = Math.max(25, maxCount);
    for (const item of floraCounts) {
      const nodes = this.popRows.get(item.key);
      if (!nodes) continue;
      nodes.fillEl.style.width = `${Math.min(100, (item.count / barScale) * 100).toFixed(1)}%`;
      nodes.countEl.textContent = item.count.toLocaleString();
    }
    this.totalBiomassEl.textContent = `${totalFlora.toLocaleString()} voxels`;

    const speciesCounts: Record<Species, number> = {
      isopod: 0,
      earthworm: 0,
      aphid: 0,
      snail: 0,
      spider: 0,
      frog: 0,
    };
    const trophicCounts: Record<TrophicGroup, number> = {
      detritivores: 0,
      herbivores: 0,
      predators: 0,
    };

    for (const agent of world.agents) {
      if (!agent.alive) continue;
      speciesCounts[agent.kind]++;
      trophicCounts[SPECIES_META[agent.kind].group]++;
    }

    for (const group of TROPHIC_GROUPS) {
      const totalEl = this.trophicCountEls.get(group.key);
      if (totalEl) totalEl.textContent = String(trophicCounts[group.key]);
      for (const kind of group.species) {
        const el = this.speciesCountEls.get(kind);
        if (el) el.textContent = String(speciesCounts[kind]);
      }
    }

    const diag = diagnoseWorld(world);
    this.ecoDiagBadgeEl.textContent = diag.label;
    this.ecoDiagBadgeEl.dataset.tone = diag.tone;

    this.birthsCountEl.textContent = world.births.toLocaleString();
    this.predationsCountEl.textContent = world.predations.toLocaleString();
    if (shouldSample) this.updateFeed(world);
  }

  // Diff the live agent set between ticks (by identity) to narrate one
  // notable event. Predations outrank births, which outrank natural deaths.
  private updateFeed(world: World): void {
    const fresh = world !== this.feedWorld;
    let caught: Agent | undefined, born: Agent | undefined, died: Agent | undefined;
    const current = new Set<Agent>();
    for (const agent of world.agents) {
      if (!agent.alive) continue;
      current.add(agent);
      if (!fresh && !this.feedAgents.has(agent) && agent.age === 0) born ??= agent;
    }
    if (!fresh) {
      for (const agent of this.feedAgents) {
        if (current.has(agent)) continue;
        if (agent.energy > 0 && agent.age < agent.maxAge) caught ??= agent;
        else died ??= agent;
      }
    }
    const predated = world.predations > this.feedPredations;
    this.feedWorld = world;
    this.feedAgents = current;
    this.feedPredations = world.predations;
    if (fresh) {
      this.feedEl.textContent = 'Watching the food web…';
      return;
    }

    let text = '';
    if (caught && predated) text = `${SPECIES_META[caught.kind].label} caught by a predator`;
    else if (born) text = `${SPECIES_META[born.kind].label} hatched`;
    else if (died) {
      text = `${SPECIES_META[died.kind].label} ${died.energy <= 0 ? 'starved' : 'died of old age'} → organic matter`;
    }
    const now = performance.now();
    // Hold each line briefly so fast-forward speeds stay readable.
    if (!text || now - this.feedShownAt < 900) return;
    this.feedShownAt = now;
    this.feedEl.textContent = `t ${world.ticks.toLocaleString()} · ${text}`;
  }

  public inspect(world: World, cell: InspectCell | null): void {
    if (!cell) {
      this.renderInspectorEmpty();
      return;
    }

    if (cell.agent) {
      this.renderAgentInspector(cell.agent, world);
      return;
    }

    if (!world.inside(cell.x, cell.y, cell.z)) {
      this.renderInspectorEmpty();
      return;
    }

    this.inspectorTitleEl.textContent = 'Voxel Inspector';

    const matDef = materials[world.get(cell.x, cell.y, cell.z)];
    const idx = world.index(cell.x, cell.y, cell.z);
    const moisturePct = Math.round((world.moisture[idx] / 255) * 100);
    const nutrientPct = Math.round((world.nutrients[idx] / 255) * 100);

    const card = createEl('div', 'viv-inspector-card');

    const header = createEl('div', 'viv-inspector-header');
    const matWrap = createEl('span', 'viv-inspector-mat');
    const swatch = createEl('span', 'viv-inspector-swatch');
    swatch.style.backgroundColor = hexColor(matDef.color);
    matWrap.append(swatch, document.createTextNode(matDef.name));
    const coords = createEl('span', 'viv-inspector-coords', `(${cell.x}, ${cell.y}, ${cell.z})`);
    header.append(matWrap, coords);

    const bars = createEl('div', 'viv-inspector-bars');
    bars.append(
      this.buildMeter('Moisture', moisturePct, 'viv-meter-fill-moisture'),
      this.buildMeter('Nutrients', nutrientPct, 'viv-meter-fill-nutrients'),
    );

    const trait = matDef.solid ? 'Solid substrate' : 'Permeable / fluid';
    card.append(header, bars, createEl('div', 'viv-inspector-note', trait));

    this.inspectorBodyEl.replaceChildren(card);
  }

  private renderAgentInspector(agent: Agent, world: World): void {
    this.inspectorTitleEl.textContent = 'Fauna Inspector';

    const meta = SPECIES_META[agent.kind];
    const stateInfo = formatAgentState(agent, world);
    const energyPct = Math.round(clamp01(agent.energy / agent.maxEnergy) * 100);
    const agePct = Math.round(clamp01(agent.age / agent.maxAge) * 100);

    const card = createEl('div', 'viv-inspector-card viv-inspector-agent');

    const header = createEl('div', 'viv-inspector-header');
    const titleWrap = createEl('span', 'viv-inspector-mat');
    const icon = createEl('span', 'viv-inspector-agent-icon');
    icon.innerHTML = ICONS[agent.kind];
    icon.style.color = meta.color;
    titleWrap.append(icon, document.createTextNode(meta.label));
    const coords = createEl('span', 'viv-inspector-coords', `(${agent.x}, ${agent.y}, ${agent.z})`);
    header.append(titleWrap, coords);

    const statusRow = createEl('div', 'viv-agent-status-row');
    const roleBadge = createEl('span', 'viv-agent-role', meta.role);
    roleBadge.dataset.group = meta.group;
    const stateBadge = createEl('span', 'viv-agent-state', stateInfo.label);
    stateBadge.dataset.tone = stateInfo.tone;
    statusRow.append(roleBadge, stateBadge);

    const energyFillClass =
      energyPct < 25 ? 'viv-meter-fill-energy-low' : 'viv-meter-fill-energy';
    const bars = createEl('div', 'viv-inspector-bars');
    bars.append(this.buildMeter('Energy', energyPct, energyFillClass));

    const note = createEl(
      'div',
      'viv-inspector-note',
      `Age ${agent.age} / ${agent.maxAge} (${agePct}%)`,
    );

    card.append(header, statusRow, bars, note);
    this.inspectorBodyEl.replaceChildren(card);
  }

  private selectPreset(key: PresetKey): void {
    this.activePreset = key;
    this.presetTitleEl.textContent = presets[key].name;
    this.clearHistory();
    this.lastTicks = -1;
    this.renderInspectorEmpty();
    this.actions.preset(key);
  }

  private selectSpeed(speed: SpeedValue): void {
    this.activeSpeed = speed;
    this.speedButtons.forEach((btn, s) => {
      btn.setAttribute('aria-pressed', String(s === speed));
    });
    if (speed === 0) {
      this.liveIndicatorEl.dataset.state = 'paused';
      this.liveLabelEl.textContent = 'Paused';
    } else {
      this.liveIndicatorEl.dataset.state = 'running';
      this.liveLabelEl.textContent = `Live · ${speed}×`;
    }
    this.actions.speed(speed);
  }

  private selectEcoMode(mode: EcoMode): void {
    this.activeEcoMode = mode;
    this.ecoButtons.forEach((btn, m) => {
      btn.setAttribute('aria-pressed', String(m === mode));
    });
    this.actions.ecoMode(mode);
  }

  private toggleLid(): void {
    this.activeLid = this.activeLid === 'closed' ? 'open' : 'closed';
    const isOpen = this.activeLid === 'open';
    this.lidBtn.textContent = isOpen ? 'Lid: Open' : 'Lid: Closed';
    this.lidBtn.setAttribute('aria-pressed', String(isOpen));
    this.actions.lid(this.activeLid);
  }

  private selectLightMode(mode: LightMode): void {
    this.activeLightMode = mode;
    this.lightButtons.forEach((btn, m) => {
      btn.setAttribute('aria-pressed', String(m === mode));
    });
    this.actions.lightMode(mode);
  }

  private selectTool(tool: ToolId): void {
    this.activeTool = tool;
    this.toolButtons.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', String(id === tool));
    });
    const actionHint =
      tool === 'inspect'
        ? 'Hover to inspect'
        : `Click to apply ${ALL_TOOLS.find((t) => t.id === tool)?.label ?? tool}`;
    this.orbitHintEl.textContent = `Drag to orbit · Scroll to zoom · ${actionHint}`;
    this.actions.tool(tool);
  }

  private makeIconButton(svg: string, label: string, onClick: () => void): HTMLButtonElement {
    const btn = createEl('button', 'viv-icon-btn');
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = svg;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private buildMetricCard(
    container: HTMLElement,
    metric: MetricKey,
    label: string,
    initialValue: string,
  ): SparkNodes {
    const card = createEl('div', 'viv-metric-card');
    card.dataset.metric = metric;

    const top = createEl('div', 'viv-metric-top');
    const labelEl = createEl('span', 'viv-metric-label', label);
    const valueEl = createEl('span', 'viv-metric-value', initialValue);
    top.append(labelEl, valueEl);

    const svg = createSvgEl('svg');
    svg.setAttribute('class', 'viv-sparkline');
    svg.setAttribute('viewBox', `0 0 ${SPARK_W} ${SPARK_H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');

    const gridLine = createSvgEl('line');
    gridLine.setAttribute('class', 'viv-spark-grid');
    gridLine.setAttribute('x1', '0');
    gridLine.setAttribute('x2', String(SPARK_W));
    gridLine.setAttribute('y1', String(SPARK_H / 2));
    gridLine.setAttribute('y2', String(SPARK_H / 2));

    const areaEl = createSvgEl('path');
    areaEl.setAttribute('class', 'viv-spark-area');

    const lineEl = createSvgEl('path');
    lineEl.setAttribute('class', 'viv-spark-line');

    const dotEl = createSvgEl('circle');
    dotEl.setAttribute('class', 'viv-spark-dot');
    dotEl.setAttribute('r', '2.1');
    dotEl.setAttribute('cx', String(SPARK_W));
    dotEl.setAttribute('cy', String(SPARK_H / 2));
    dotEl.style.display = 'none';

    svg.append(gridLine, areaEl, lineEl, dotEl);
    card.append(top, svg);
    container.append(card);

    return { valueEl, lineEl, areaEl, dotEl };
  }

  private buildMeter(label: string, pct: number, fillClass: string): HTMLElement {
    const meter = createEl('div', 'viv-meter');
    const head = createEl('div', 'viv-meter-head');
    head.append(
      createEl('span', undefined, label),
      createEl('span', 'viv-meter-val', `${pct}%`),
    );
    const track = createEl('div', 'viv-bar-track');
    const fill = createEl('div', `viv-bar-fill ${fillClass}`);
    fill.style.width = `${pct}%`;
    track.append(fill);
    meter.append(head, track);
    return meter;
  }

  private renderInspectorEmpty(): void {
    this.inspectorTitleEl.textContent = 'Voxel Inspector';
    const empty = createEl(
      'p',
      'viv-inspector-empty',
      'Hover over a voxel or creature to inspect its properties.',
    );
    this.inspectorBodyEl.replaceChildren(empty);
  }

  private clearHistory(): void {
    this.history.humidity.length = 0;
    this.history.o2.length = 0;
    this.history.co2.length = 0;
    this.history.light.length = 0;
  }

  private pushSample(key: MetricKey, value: number): void {
    const arr = this.history[key];
    arr.push(value);
    if (arr.length > HISTORY_LIMIT) {
      arr.shift();
    }
  }

  private renderSparklineAuto(
    key: MetricKey,
    minSpan: number,
    floorVal: number,
    ceilVal: number,
  ): void {
    const arr = this.history[key];
    if (arr.length === 0) return;

    let min = arr[0];
    let max = arr[0];
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] < min) min = arr[i];
      if (arr[i] > max) max = arr[i];
    }

    const span = max - min;
    if (span < minSpan) {
      const mid = (min + max) * 0.5;
      min = Math.max(floorVal, mid - minSpan * 0.5);
      max = Math.min(ceilVal, min + minSpan);
      if (max - min < minSpan) {
        min = Math.max(floorVal, max - minSpan);
      }
    } else {
      const pad = span * 0.12;
      min = Math.max(floorVal, min - pad);
      max = Math.min(ceilVal, max + pad);
    }

    this.renderSparkline(key, min, max);
  }

  private renderSparkline(key: MetricKey, min: number, max: number): void {
    const arr = this.history[key];
    const nodes = this.sparkNodes[key];
    if (arr.length === 0) {
      nodes.lineEl.setAttribute('d', '');
      nodes.areaEl.setAttribute('d', '');
      nodes.dotEl.style.display = 'none';
      return;
    }

    const range = max > min ? max - min : 1;
    const padY = 3;
    const usableH = SPARK_H - padY * 2;
    const toY = (v: number): number => {
      const t = clamp01((v - min) / range);
      return padY + (1 - t) * usableH;
    };

    if (arr.length === 1) {
      const y = toY(arr[0]);
      nodes.lineEl.setAttribute('d', `M 0 ${y.toFixed(1)} L ${SPARK_W} ${y.toFixed(1)}`);
      nodes.areaEl.setAttribute(
        'd',
        `M 0 ${SPARK_H} L 0 ${y.toFixed(1)} L ${SPARK_W} ${y.toFixed(1)} L ${SPARK_W} ${SPARK_H} Z`,
      );
      nodes.dotEl.setAttribute('cx', String(SPARK_W - 2));
      nodes.dotEl.setAttribute('cy', y.toFixed(1));
      nodes.dotEl.style.display = '';
      return;
    }

    const stepX = SPARK_W / (arr.length - 1);
    let lineD = '';
    let lastX = 0;
    let lastY = 0;

    for (let i = 0; i < arr.length; i++) {
      const x = i * stepX;
      const y = toY(arr[i]);
      lineD += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      lastX = x;
      lastY = y;
    }

    const areaD = `${lineD} L ${lastX.toFixed(1)} ${SPARK_H} L 0 ${SPARK_H} Z`;
    nodes.lineEl.setAttribute('d', lineD);
    nodes.areaEl.setAttribute('d', areaD);
    nodes.dotEl.setAttribute('cx', Math.min(SPARK_W - 2, lastX).toFixed(1));
    nodes.dotEl.setAttribute('cy', lastY.toFixed(1));
    nodes.dotEl.style.display = '';
  }
}
