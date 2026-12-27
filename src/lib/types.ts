export type Mode = 'wind' | 'gust';
export type ChartKind = 'wind' | 'waves';

export interface ModelCompare {
    ws: number;
    wd: number | null;
    wg: number | null;
    bias: number | null;
    n: number;
}

export interface Trend {
    dws?: number;
    dwd?: number;
}

export interface Station {
    id: string;
    src: string;
    name: string;
    lat: number;
    lon: number;
    url?: string | null;
    t: number; // epoch s
    ws: number | null;
    wg: number | null;
    wd: number | null;
    hs: number | null;
    tp: number | null;
    mwd: number | null;
    stale_min: number;
    prio?: boolean;
    offshore?: boolean;
    dup?: string;
    trend?: Trend;
    models?: Record<string, ModelCompare>;
    cam?: { name: string; url: string };
}

export interface SourceInfo {
    name: string;
    url: string;
    licence: string;
}

export interface StationsFile {
    v: number;
    updated: number;
    sources: Record<string, SourceInfo>;
    status: Record<string, { ok: boolean; n: number; error?: string }>;
    models: { names: Record<string, string>; at: number };
    stations: Station[];
}

/** Une mesure historique décodée */
export interface HistPoint {
    t: number; // epoch s
    ws: number | null;
    wg: number | null;
    wd: number | null;
    hs: number | null;
    mwd: number | null;
}

export interface HistoryFile {
    t0: number;
    step: number;
    stations: Record<string, HistPoint[]>;
}
