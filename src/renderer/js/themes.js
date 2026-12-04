// Theme presets and the CSS variables they set.
export const THEMES = {
  midnight: { name: 'Midnight', ja: '真夜中', dark: true, bg: '#12141c', surface: '#1b1f2b', raised: '#262b3b', fg: '#e8eaf2', muted: '#9aa1b5', accent: '#7aa2ff', accent2: '#c18cff', hl: '#ffd166' },
  sakura: { name: 'Sakura', ja: '桜', dark: false, bg: '#fff5f7', surface: '#ffffff', raised: '#ffe6ed', fg: '#3a2a30', muted: '#8d6f78', accent: '#e0567a', accent2: '#f0a04b', hl: '#ff5c8a' },
  matcha: { name: 'Matcha', ja: '抹茶', dark: true, bg: '#141913', surface: '#1c231a', raised: '#283322', fg: '#e9f0e2', muted: '#a3b296', accent: '#9ccc65', accent2: '#e0c36b', hl: '#d4ed8a' },
  neon: { name: 'Neon Tokyo', ja: 'ネオン東京', dark: true, bg: '#0a0a12', surface: '#13131f', raised: '#1e1e30', fg: '#f0f0ff', muted: '#8a8aa8', accent: '#00e5ff', accent2: '#ff2bd6', hl: '#ff2bd6' },
  washi: { name: 'Washi', ja: '和紙', dark: false, bg: '#f3ede1', surface: '#fbf8f1', raised: '#e9e0cd', fg: '#2b2620', muted: '#7a6f5f', accent: '#b5442c', accent2: '#2d5d7b', hl: '#b5442c', font: "'Yu Mincho', 'YuMincho', 'BIZ UDMincho', serif" },
  sunset: { name: 'Sunset', ja: '夕焼け', dark: true, bg: '#1c1220', surface: '#271827', raised: '#352032', fg: '#fbeef0', muted: '#b89aa6', accent: '#ff8a5b', accent2: '#ffc75f', hl: '#ffc75f' },
  amoled: { name: 'AMOLED', ja: '漆黒', dark: true, bg: '#000000', surface: '#0b0b0b', raised: '#171717', fg: '#f2f2f2', muted: '#8c8c8c', accent: '#4dd0e1', accent2: '#ffffff', hl: '#4dd0e1' },
};

export const FONTS = [
  ['', 'Theme default'],
  ["'Yu Gothic UI', 'Meiryo UI', sans-serif", 'Yu Gothic UI'],
  ["'Meiryo', sans-serif", 'Meiryo'],
  ["'BIZ UDPGothic', 'BIZ UDGothic', sans-serif", 'BIZ UDGothic'],
  ["'Yu Mincho', 'BIZ UDMincho', serif", 'Yu Mincho (serif)'],
  ["'MS PGothic', sans-serif", 'MS Gothic'],
  ["'Segoe UI', 'Yu Gothic UI', sans-serif", 'Segoe UI'],
];

const DEFAULT_FONT = "'Segoe UI Variable Text', 'Segoe UI', 'Yu Gothic UI', 'Meiryo UI', sans-serif";

function rgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function themeColors(s) {
  const base = THEMES[s.theme] || THEMES.midnight;
  return { ...base, ...(s.themeCustom || {}) };
}

export function applyTheme(s) {
  const c = themeColors(s);
  const r = document.documentElement.style;
  const op = s.panelOpacity;
  const set = (k, v) => r.setProperty(k, v);
  set('--bg', c.bg); set('--surface', c.surface); set('--raised', c.raised);
  set('--fg', c.fg); set('--muted', c.muted); set('--accent', c.accent); set('--accent2', c.accent2); set('--hl', c.hl);
  set('--bg-rgb', rgb(c.bg).join(',')); set('--surface-rgb', rgb(c.surface).join(',')); set('--accent-rgb', rgb(c.accent).join(',')); set('--hl-rgb', rgb(c.hl).join(','));
  set('--panel', `rgba(${rgb(c.bg).join(',')},${op})`);
  set('--panel-solid', c.bg);
  set('--card', `rgba(${rgb(c.surface).join(',')},${Math.min(1, op + 0.04)})`);
  set('--border', c.dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)');
  set('--shadow', c.dark ? '0 18px 60px rgba(0,0,0,0.55)' : '0 18px 50px rgba(60,30,40,0.22)');
  set('--font', s.fontFamily || c.font || DEFAULT_FONT);
  set('--fs', `${15 * (s.fontScale || 1)}px`);
  set('--radius', `${s.radius}px`);
  set('--tint', s.backgroundTint);
  const ms = { off: 0, fast: 120, normal: 220, slow: 380 }[s.animations] ?? 220;
  set('--dur', `${ms}ms`);
  document.documentElement.dataset.anim = s.animations === 'off' ? 'off' : s.animationStyle;
  document.documentElement.dataset.dark = c.dark ? '1' : '0';
}
