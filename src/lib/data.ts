import { HISTORY_URL, STATIONS_URL } from './config';
import type { HistoryFile, HistPoint, ModelSeries, Station, StationsFile } from './types';

const bust = (url: string) => `${url}?v=${Math.floor(Date.now() / 60000)}`;

export const loadStations = async (): Promise<StationsFile> => {
    const res = await fetch(bust(STATIONS_URL), { cache: 'no-store' });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const d = await res.json();
    if (!d || !Array.isArray(d.stations)) {
        throw new Error('Format inattendu');
    }
    return d as StationsFile;
};

export const loadHistory = async (): Promise<HistoryFile> => {
    const res = await fetch(bust(HISTORY_URL), { cache: 'no-store' });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const d = await res.json();
    const t0 = Number(d.t0);
    const step = Number(d.step);
    const stations: Record<string, HistPoint[]> = {};
    const q = (v: unknown, f: number) => (typeof v === 'number' ? v / f : null);
    for (const [id, rows] of Object.entries<any>(d.stations || {})) {
        stations[id] = (rows as any[]).map(r => ({
            t: t0 + Number(r[0]) * step,
            ws: q(r[1], 10),
            wg: q(r[2], 10),
            wd: q(r[3], 1),
            hs: q(r[4], 100),
            mwd: q(r[5], 1),
        }));
    }
    const models: Record<string, ModelSeries> = {};
    for (const [id, m] of Object.entries<any>(d.models || {})) {
        const mt0 = Number(m.t0);
        const mstep = Number(m.step) || 3600;
        const series: ModelSeries['series'] = {};
        let n = 0;
        for (const [key, rows] of Object.entries<any>(m)) {
            if (!Array.isArray(rows)) {
                continue;
            }
            series[key] = rows.map((r: any[]) => ({ ws: q(r[0], 10), wg: q(r[1], 10), wd: q(r[2], 1) }));
            n = Math.max(n, rows.length);
        }
        models[id] = { t: Array.from({ length: n }, (_, i) => mt0 + i * mstep), series };
    }
    return { t0, step, stations, models };
};

/** Mesure historique la plus proche de l'instant t (s), à moins de maxGap secondes */
export const histAt = (pts: HistPoint[] | undefined, t: number, maxGap = 1800): HistPoint | null => {
    if (!pts || !pts.length) {
        return null;
    }
    let best: HistPoint | null = null;
    let gap = Infinity;
    for (const p of pts) {
        const g = Math.abs(p.t - t);
        if (g < gap) {
            gap = g;
            best = p;
        }
    }
    return best && gap <= maxGap ? best : null;
};

/** Valeurs affichées d'un capteur : en direct, ou rejouées depuis l'historique */
export interface Shown {
    ws: number | null;
    wg: number | null;
    wd: number | null;
    hs: number | null;
    mwd: number | null;
    tp: number | null;
    t: number;
    replay: boolean;
}

export const liveValues = (s: Station): Shown => ({
    ws: s.ws,
    wg: s.wg,
    wd: s.wd,
    hs: s.hs,
    mwd: s.mwd,
    tp: s.tp,
    t: s.t,
    replay: false,
});

export const replayValues = (p: HistPoint): Shown => ({
    ws: p.ws,
    wg: p.wg,
    wd: p.wd,
    hs: p.hs,
    mwd: p.mwd,
    tp: null,
    t: p.t,
    replay: true,
});
