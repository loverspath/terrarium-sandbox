import type { World } from '../core/world';
import { Mat, materials } from '../materials/registry';
import './style.css';

import { presets, type PresetKey } from '../templates/presets';
export type SpeedValue = 0 | 1 | 5;
export type ToolId =
  | 'inspect'
  | 'water'
  | 'soil'
  | 'seed'
  | 'spore'
  | 'isopod'
  | 'earthworm';

export interface PanelActions {
  preset: (key: PresetKey) => void;
  speed: (s: SpeedValue) => void;
  tool: (t: ToolId) => void;
  zoom: (factor: number) => void;
  reset: () => void;
}

type MetricKey = 'humidity' | 'o2' | 'co2' | 'light';

interface SparkNodes {
  valueEl: HTMLElement;
  lineEl: SVGPathElement;
  areaEl: SVGPathElement;
  dotEl: SVGCircleElement;
}

interface PopRowNodes {
  swatchEl: HTMLElement;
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
} as const;

const TOOLS: ReadonlyArray<{ id: ToolId; label: string; hint: string }> = [
  { id: 'inspect', label: 'Inspect', hint: 'Click any voxel to inspect material, moisture, and nutrients' },
  { id: 'water', label: 'Water', hint: 'Click to mist or add water droplets' },
  { id: 'soil', label: 'Soil', hint: 'Click to deposit nutrient-rich soil' },
  { id: 'seed', label: 'Seed', hint: 'Click on soil to plant botanical sprouts' },
  { id: 'spore', label: 'Spore', hint: 'Click on damp substrate to inoculate mycelium' },
  { id: 'isopod', label: 'Isopod', hint: 'Click to introduce a detritivore isopod' },
  { id: 'earthworm', label: 'Worm', hint: 'Click to introduce a burrowing earthworm' },
];

const FLORA_ROWS: ReadonlyArray<{
  key: string;
  label: string;
  mats: readonly Mat[];
  swatchMat: Mat;
  fallbackColor: string;
}> = [
  { key: 'foliage', label: 'Foliage', mats: [Mat.Leaf, Mat.Stem], swatchMat: Mat.Leaf, fallbackColor: '#4c7c4a' },
  { key: 'moss', label: 'Moss', mats: [Mat.Moss], swatchMat: Mat.Moss, fallbackColor: '#5c8a47' },
  { key: 'mycelium', label: 'Mycelium', mats: [Mat.Mycelium], swatchMat: Mat.Mycelium, fallbackColor: '#cfc6b4' },
  { key: 'mushroom', label: 'Mushrooms', mats: [Mat.Mushroom], swatchMat: Mat.Mushroom, fallbackColor: '#b57b52' },
  { key: 'roots', label: 'Roots', mats: [Mat.Root], swatchMat: Mat.Root, fallbackColor: '#8b6f4e' },
  { key: 'organic', label: 'Detritus', mats: [Mat.OrganicMatter], swatchMat: Mat.OrganicMatter, fallbackColor: '#6d5843' },
];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function hexColor(color: number | undefined, fallback = '#7f8f82'): string {
  if (typeof color !== 'number' || Number.isNaN(color)) return fallback;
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

  private readonly presetTitleEl: HTMLElement;
  private readonly gridLabel: HTMLElement;
  private readonly speedButtons = new Map<SpeedValue, HTMLButtonElement>();
  private readonly toolButtons = new Map<ToolId, HTMLButtonElement>();

  private readonly liveIndicatorEl: HTMLElement;
  private readonly liveLabelEl: HTMLElement;
  private readonly liveTicksEl: HTMLElement;
  private readonly orbitHintEl: HTMLElement;
  private readonly atmoPhaseEl: HTMLElement;

  private readonly sparkNodes: Record<MetricKey, SparkNodes>;
  private readonly popRows = new Map<string, PopRowNodes>();
  private readonly isopodCountEl: HTMLElement;
  private readonly wormCountEl: HTMLElement;
  private readonly totalBiomassEl: HTMLElement;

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
    this.liveIndicatorEl = createEl('div', 'viv-live-indicator');
    this.liveIndicatorEl.dataset.state = 'running';
    const liveDot = createEl('span', 'viv-live-dot');
    this.liveLabelEl = createEl('span', 'viv-live-label', 'Live · 1×');
    this.liveTicksEl = createEl('span', 'viv-live-ticks', 't = 0');
    this.liveIndicatorEl.append(liveDot, this.liveLabelEl, this.liveTicksEl);
    headerStatus.append(this.liveIndicatorEl);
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
    toolsHead.append(
      createEl('h3', 'viv-section-title', 'Field Controls'),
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

    const toolGrid = createEl('div', 'viv-tool-grid');
    toolGrid.setAttribute('role', 'group');
    toolGrid.setAttribute('aria-label', 'Field tools');
    TOOLS.forEach(({ id, label, hint }) => {
      const btn = createEl('button', 'viv-tool-btn');
      btn.type = 'button';
      btn.title = hint;
      btn.setAttribute('aria-pressed', String(id === this.activeTool));
      btn.innerHTML = `${ICONS[id]}<span class="viv-tool-label">${label}</span>`;
      btn.addEventListener('click', () => this.selectTool(id));
      this.toolButtons.set(id, btn);
      toolGrid.append(btn);
    });
    toolsSection.append(toolsHead, speedGroup, toolGrid);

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
    popHead.append(createEl('h3', 'viv-section-title', 'Populations'), this.totalBiomassEl);

    const popList = createEl('div', 'viv-pop-list');
    FLORA_ROWS.forEach((row) => {
      const color = hexColor(materials[row.swatchMat]?.color, row.fallbackColor);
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
      this.popRows.set(row.key, { swatchEl, fillEl, countEl });
    });

    const faunaRow = createEl('div', 'viv-fauna-row');
    const isoCard = createEl('div', 'viv-fauna-card');
    const isoLabel = createEl('span', 'viv-fauna-label');
    isoLabel.innerHTML = `${ICONS.isopod}<span>Isopods</span>`;
    this.isopodCountEl = createEl('span', 'viv-fauna-count', '0');
    isoCard.append(isoLabel, this.isopodCountEl);

    const wormCard = createEl('div', 'viv-fauna-card');
    const wormLabel = createEl('span', 'viv-fauna-label');
    wormLabel.innerHTML = `${ICONS.earthworm}<span>Earthworms</span>`;
    this.wormCountEl = createEl('span', 'viv-fauna-count', '0');
    wormCard.append(wormLabel, this.wormCountEl);

    faunaRow.append(isoCard, wormCard);
    popSection.append(popHead, popList, faunaRow);

    // Section 4: Contextual Inspector
    const inspectSection = createEl('section', 'viv-section');
    const inspectHead = createEl('div', 'viv-section-head');
    inspectHead.append(
      createEl('h3', 'viv-section-title', 'Voxel Inspector'),
    );
    this.inspectorBodyEl = createEl('div');
    this.renderInspectorEmpty();
    inspectSection.append(inspectHead, this.inspectorBodyEl);

    sidebar.append(toolsSection, atmoSection, popSection, inspectSection);
    main.append(stage, sidebar);
    app.append(header, main);
    root.append(app);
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
    const counts = world.counts;
    const values: Array<{ key: string; count: number; swatchMat: Mat; fallbackColor: string }> = [];
    let maxCount = 0;
    let totalFlora = 0;

    for (const row of FLORA_ROWS) {
      let sum = 0;
      if (counts) {
        for (const matId of row.mats) {
          sum += counts[matId] ?? 0;
        }
      }
      if (sum > maxCount) maxCount = sum;
      totalFlora += sum;
      values.push({ key: row.key, count: sum, swatchMat: row.swatchMat, fallbackColor: row.fallbackColor });
    }

    const barScale = Math.max(25, maxCount);
    for (const item of values) {
      const nodes = this.popRows.get(item.key);
      if (!nodes) continue;
      const color = hexColor(materials[item.swatchMat]?.color, item.fallbackColor);
      nodes.swatchEl.style.backgroundColor = color;
      nodes.fillEl.style.backgroundColor = color;
      nodes.fillEl.style.width = `${Math.min(100, (item.count / barScale) * 100).toFixed(1)}%`;
      nodes.countEl.textContent = item.count.toLocaleString();
    }
    this.totalBiomassEl.textContent = `${totalFlora.toLocaleString()} voxels`;

    let isopods = 0;
    let worms = 0;
    for (const agent of world.agents) {
      if (agent.kind === 'isopod') isopods++;
      else if (agent.kind === 'earthworm') worms++;
    }
    this.isopodCountEl.textContent = String(isopods);
    this.wormCountEl.textContent = String(worms);
  }

  public inspect(world: World, cell: { x: number; y: number; z: number } | null): void {
    if (!cell || !world.inside(cell.x, cell.y, cell.z)) {
      this.renderInspectorEmpty();
      return;
    }

    const matId = world.get(cell.x, cell.y, cell.z);
    const matDef = materials[matId];
    const idx = world.index(cell.x, cell.y, cell.z);
    const moisturePct = Math.round(((world.moisture[idx] ?? 0) / 255) * 100);
    const nutrientPct = Math.round(((world.nutrients[idx] ?? 0) / 255) * 100);
    const color = hexColor(matDef?.color, '#9aa89c');
    const name = matDef?.name ?? `Material #${matId}`;

    let nearbyAgent: string | null = null;
    for (const agent of world.agents) {
      const dx = agent.x - cell.x;
      const dy = agent.y - cell.y;
      const dz = agent.z - cell.z;
      if (dx * dx + dy * dy + dz * dz <= 2.25) {
        nearbyAgent = agent.kind === 'isopod' ? 'Isopod nearby' : 'Earthworm nearby';
        break;
      }
    }

    const card = createEl('div', 'viv-inspector-card');

    const header = createEl('div', 'viv-inspector-header');
    const matWrap = createEl('span', 'viv-inspector-mat');
    const swatch = createEl('span', 'viv-inspector-swatch');
    swatch.style.backgroundColor = color;
    matWrap.append(swatch, document.createTextNode(name));
    const coords = createEl('span', 'viv-inspector-coords', `(${cell.x}, ${cell.y}, ${cell.z})`);
    header.append(matWrap, coords);

    const bars = createEl('div', 'viv-inspector-bars');
    bars.append(
      this.buildMeter('Moisture', moisturePct, 'viv-meter-fill-moisture'),
      this.buildMeter('Nutrients', nutrientPct, 'viv-meter-fill-nutrients'),
    );

    card.append(header, bars);

    const traits: string[] = [];
    if (matDef) {
      traits.push(matDef.solid ? 'Solid substrate' : 'Permeable / fluid');
    }
    if (nearbyAgent) {
      traits.push(nearbyAgent);
    }
    if (traits.length > 0) {
      card.append(createEl('div', 'viv-inspector-note', traits.join(' · ')));
    }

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

  private selectTool(tool: ToolId): void {
    this.activeTool = tool;
    this.toolButtons.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', String(id === tool));
    });
    const actionHint =
      tool === 'inspect'
        ? 'Hover to inspect'
        : `Click to apply ${TOOLS.find((t) => t.id === tool)?.label ?? tool}`;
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
    const empty = createEl(
      'p',
      'viv-inspector-empty',
      'Hover over a voxel to read its material, moisture, and nutrients.',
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
