/** Échelle de couleurs du vent (nœuds), calée sur Beaufort comme Windmorbihan */
const WIND_SCALE: [number, string][] = [
    [7, '#8ecdf5'],
    [11, '#4fbf6a'],
    [17, '#c4dc3a'],
    [22, '#ffc93c'],
    [28, '#ff8a3d'],
    [34, '#e8403a'],
    [41, '#b4229b'],
    [Infinity, '#6a1b9a'],
];

const WAVE_SCALE: [number, string][] = [
    [0.5, '#8ecdf5'],
    [1.25, '#4fbf6a'],
    [2.5, '#ffc93c'],
    [4, '#ff8a3d'],
    [6, '#e8403a'],
    [Infinity, '#b4229b'],
];

const pick = (scale: [number, string][], v: number) => (scale.find(([max]) => v < max) || scale[scale.length - 1])[1];

export const windColor = (kn: number | null) => (kn === null ? '#9aa3ad' : pick(WIND_SCALE, kn));
export const waveColor = (m: number | null) => (m === null ? '#9aa3ad' : pick(WAVE_SCALE, m));

export const beaufort = (kn: number) => {
    const limits = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
    const b = limits.findIndex(l => kn < l);
    return b === -1 ? 12 : b;
};

const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
export const cardinal = (deg: number | null) => (deg === null ? '' : DIRS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]);

export const kn = (v: number | null, digits = 0) => (v === null ? '–' : `${v.toFixed(digits)} nd`);

export const escapeHtml = (s: unknown) =>
    String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const hm = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const dhm = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
});

export const parisTime = (epochS: number) => hm.format(new Date(epochS * 1000));
export const parisDayTime = (epochS: number) => dhm.format(new Date(epochS * 1000));

export const ago = (epochS: number, nowMs = Date.now()) => {
    const min = Math.max(0, Math.round((nowMs / 1000 - epochS) / 60));
    if (min < 1) {
        return "à l'instant";
    }
    if (min < 60) {
        return `il y a ${min} min`;
    }
    const h = Math.floor(min / 60);
    return h < 24 ? `il y a ${h} h ${String(min % 60).padStart(2, '0')}` : `il y a ${Math.floor(h / 24)} j`;
};

export const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`;
