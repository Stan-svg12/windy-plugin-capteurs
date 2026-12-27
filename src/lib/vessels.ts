import { HAS_REPO, VESSELS_URL } from './config';
import { ago, cardinal, escapeHtml, parisTime } from './format';
import type { Station } from './types';

export type ShipMode = 'none' | 'all' | 'fleet';

export interface Vessel {
    mmsi: string;
    lat: number;
    lon: number;
    sog: number | null;
    cog: number | null;
    hdg: number | null;
    cat: string;
    t: number;
    name: string;
}

export interface FleetInfo {
    name: string;
    group: string;
    dest?: string | null;
    len?: number | null;
    type?: string;
    track?: [number, number, number][];
    missing?: boolean;
}

export interface VesselsFile {
    updated: number;
    vessels: Vessel[];
    fleet: Record<string, FleetInfo>;
    details: Record<string, { dest?: string; len?: number }>;
}

export const CATS: Record<string, { label: string; color: string }> = {
    sailing: { label: 'Voilier', color: '#ffffff' },
    pleasure: { label: 'Plaisance', color: '#d7a6ff' },
    fishing: { label: 'Pêche', color: '#ff9f43' },
    passenger: { label: 'Passagers', color: '#3fa7ff' },
    cargo: { label: 'Cargo', color: '#5ad17a' },
    tanker: { label: 'Tanker', color: '#ff5a5a' },
    highspeed: { label: 'Grande vitesse', color: '#ffe14d' },
    special: { label: 'Service (pilote, SNSM, remorqueur…)', color: '#36e0d0' },
    other: { label: 'Autre', color: '#b0b8c1' },
    unknown: { label: 'Type inconnu', color: '#8a939c' },
};

export const loadVessels = async (): Promise<VesselsFile | null> => {
    if (!HAS_REPO) {
        return null;
    }
    const res = await fetch(`${VESSELS_URL}?v=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
    if (res.status === 404) {
        return null; // AIS pas encore branché
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const d = await res.json();
    const vessels: Vessel[] = (d.vessels || []).map((r: any[]) => ({
        mmsi: String(r[0]),
        lat: Number(r[1]),
        lon: Number(r[2]),
        sog: r[3] ?? null,
        cog: r[4] ?? null,
        hdg: r[5] ?? null,
        cat: String(r[6] || 'unknown'),
        t: Number(r[7]),
        name: String(r[8] || ''),
    }));
    return { updated: Number(d.updated), vessels, fleet: d.fleet || {}, details: d.details || {} };
};

/** Recherche par MMSI (exact ou début) ou par nom (contient), insensible à la casse et aux accents */
export const searchVessels = (file: VesselsFile | null, q: string, limit = 8): Vessel[] => {
    if (!file) {
        return [];
    }
    const norm = (s: string) =>
        s
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toUpperCase()
            .trim();
    const n = norm(q);
    if (n.length < 2) {
        return [];
    }
    const digits = /^\d+$/.test(n);
    return file.vessels
        .filter(v => (digits ? v.mmsi.startsWith(n) : norm(v.name).includes(n)))
        .sort((a, b) => Number(norm(b.name).startsWith(n)) - Number(norm(a.name).startsWith(n)) || b.t - a.t)
        .slice(0, limit);
};

const dist2 = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
    const dy = a.lat - b.lat;
    const dx = (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180);
    return dx * dx + dy * dy;
};

/** Capteur de vent le plus proche (moins de 25 km) */
export const nearestStation = (v: { lat: number; lon: number }, stations: Station[]) => {
    let best: Station | null = null;
    let bd = Infinity;
    for (const s of stations) {
        if (s.ws === null || s.dup) {
            continue;
        }
        const d = dist2(v, s);
        if (d < bd) {
            bd = d;
            best = s;
        }
    }
    const km = Math.sqrt(bd) * 111.2;
    return best && km <= 25 ? { s: best, km } : null;
};

const shipSvg = (color: string, rot: number | null, big: boolean) => {
    const s = big ? 1.35 : 1;
    if (rot === null) {
        return `<svg viewBox="-8 -8 16 16" width="${12 * s}" height="${12 * s}"><circle r="4" fill="${color}" stroke="#111" stroke-width="1.2"/></svg>`;
    }
    return `<svg viewBox="-9 -9 18 18" width="${16 * s}" height="${16 * s}"><g transform="rotate(${rot})"><path d="M0,-8 L5,6 L0,3.5 L-5,6 Z" fill="${color}" stroke="#111" stroke-width="1.1"/></g></svg>`;
};

interface VOptions {
    onSelect: (mmsi: string) => void;
}

/** Couche des navires : rendu limité à la zone visible, priorité à la flotte, aux navires en route et aux voiliers */
export class VesselLayer {
    private map: any;
    private opts: VOptions;
    private markers = new Map<string, any>();
    private tracks: any = null;
    private last: { file: VesselsFile; mode: ShipMode; fleetSet: Set<string> } | null = null;
    private onMove = () => this.render();
    private static MAX = 450;

    constructor(map: any, opts: VOptions) {
        this.map = map;
        this.opts = opts;
        this.map.on('moveend', this.onMove);
    }

    update(file: VesselsFile | null, mode: ShipMode, fleetSet: Set<string>) {
        this.last = file ? { file, mode, fleetSet } : null;
        this.render();
    }

    private render() {
        const keep = new Set<string>();
        if (this.tracks) {
            this.map.removeLayer(this.tracks);
            this.tracks = null;
        }
        if (this.last && this.last.mode !== 'none') {
            const { file, mode, fleetSet } = this.last;
            const bounds = this.map.getBounds().pad(0.1);
            const nowS = Date.now() / 1000;
            let list = file.vessels.filter(v => (mode === 'fleet' ? fleetSet.has(v.mmsi) : true));
            if (mode === 'all') {
                list = list.filter(v => bounds.contains([v.lat, v.lon]));
                list.sort(
                    (a, b) =>
                        Number(fleetSet.has(b.mmsi)) - Number(fleetSet.has(a.mmsi)) ||
                        Number((b.sog ?? 0) > 0.5) - Number((a.sog ?? 0) > 0.5) ||
                        Number(b.cat === 'sailing') - Number(a.cat === 'sailing') ||
                        b.t - a.t,
                );
                list = list.slice(0, VesselLayer.MAX);
            }
            const g = L.layerGroup();
            for (const v of list) {
                const inFleet = fleetSet.has(v.mmsi);
                const cat = CATS[v.cat] || CATS.unknown;
                const moving = (v.sog ?? 0) > 0.5;
                const rot = v.hdg ?? (moving ? v.cog : null);
                const stale = nowS - v.t > 30 * 60;
                const label = inFleet ? `<span>${escapeHtml(file.fleet[v.mmsi]?.name || v.name || v.mmsi)}</span>` : '';
                const html = `<div class="cpt-ship${inFleet ? ' cpt-ship--fleet' : ''}${stale ? ' cpt-ship--stale' : ''}">${shipSvg(
                    inFleet ? '#ffd54a' : cat.color,
                    rot,
                    inFleet,
                )}${label}</div>`;
                keep.add(v.mmsi);
                const icon = L.divIcon({ className: 'cpt-icon', html, iconSize: [22, 22], iconAnchor: [11, 11] });
                const ex = this.markers.get(v.mmsi);
                if (ex) {
                    ex.setLatLng([v.lat, v.lon]);
                    if (ex._cptHtml !== html) {
                        ex.setIcon(icon);
                        ex._cptHtml = html;
                    }
                } else {
                    const mk: any = L.marker([v.lat, v.lon], {
                        icon,
                        zIndexOffset: inFleet ? 3000 : -500,
                        title: v.name || v.mmsi,
                    });
                    mk._cptHtml = html;
                    mk.on('click', () => this.opts.onSelect(v.mmsi));
                    mk.addTo(this.map);
                    this.markers.set(v.mmsi, mk);
                }
                const tr = inFleet ? file.fleet[v.mmsi]?.track : null;
                if (tr && tr.length > 1) {
                    L.polyline(
                        tr.map(p => [p[1], p[2]]),
                        { color: '#ffd54a', weight: 2, opacity: 0.8, dashArray: '4 4', interactive: false },
                    ).addTo(g);
                }
            }
            g.addTo(this.map);
            this.tracks = g;
        }
        for (const [id, mk] of this.markers) {
            if (!keep.has(id)) {
                this.map.removeLayer(mk);
                this.markers.delete(id);
            }
        }
    }

    destroy() {
        this.map.off('moveend', this.onMove);
        this.last = null;
        this.render();
    }
}

export interface VesselPopupCtx {
    file: VesselsFile;
    stations: Station[];
    inFleet: boolean;
    inPersonal: boolean;
    windyModel: { ws: number; wd: number; name: string } | null;
    nowMs: number;
}

export const vesselPopupHtml = (v: Vessel, ctx: VesselPopupCtx) => {
    const f = ctx.file.fleet[v.mmsi];
    const det = ctx.file.details[v.mmsi] || {};
    const cat = CATS[v.cat] || CATS.unknown;
    const name = f?.name || v.name || `MMSI ${v.mmsi}`;
    const near = nearestStation(v, ctx.stations);
    const wind = near
        ? `<div class="cpt-pop__trend"><b>Vent mesuré</b> · ${escapeHtml(near.s.name)} (${near.km.toFixed(0)} km) : ${Math.round(
              near.s.ws as number,
          )} nd${near.s.wg !== null ? `, rafales ${Math.round(near.s.wg)}` : ''}${near.s.wd !== null ? `, ${Math.round(near.s.wd)}° ${cardinal(near.s.wd)}` : ''}</div>`
        : '';
    const model = ctx.windyModel
        ? `<div class="cpt-pop__sub">Carte Windy (${escapeHtml(ctx.windyModel.name)}) à sa position : ${Math.round(ctx.windyModel.ws)} nd, ${Math.round(
              ctx.windyModel.wd,
          )}°</div>`
        : '';
    const rows = [
        ['Vitesse', v.sog === null ? '–' : `${v.sog.toFixed(1)} nd`],
        ['Route', v.cog === null ? '–' : `${Math.round(v.cog)}° ${cardinal(v.cog)}`],
        ['Cap', v.hdg === null ? '–' : `${v.hdg}°`],
        ['Destination', (f?.dest || det.dest || '–') as string],
        ['Longueur', f?.len || det.len ? `${f?.len || det.len} m` : '–'],
    ]
        .map(([k, val]) => `<tr><td>${k}</td><td><b>${escapeHtml(val)}</b></td></tr>`)
        .join('');
    const fleetBtn = ctx.inFleet
        ? `<span class="cpt-badge">${escapeHtml(f?.group || 'Ma flotte')}</span>`
        : `<a href="#" data-cpt-action="${ctx.inPersonal ? 'unfollow' : 'follow'}" data-mmsi="${v.mmsi}">${
              ctx.inPersonal ? '★ Retirer de ma flotte' : '☆ Ajouter à ma flotte'
          }</a>`;
    return `<div class="cpt-pop">
  <div class="cpt-pop__head"><b>${escapeHtml(name)}</b></div>
  <div class="cpt-pop__sub">${escapeHtml(cat.label)} · MMSI ${v.mmsi} · ${ago(v.t, ctx.nowMs)} (${parisTime(v.t)})</div>
  <table class="cpt-pop__models">${rows}</table>
  ${wind}${model}
  <div class="cpt-pop__hint">Positions AIS côtières, décalage de quelques minutes. Au large (au delà d'environ 40 milles), le bateau peut disparaître.</div>
  <div class="cpt-pop__links">
    <a href="https://www.marinetraffic.com/en/ais/details/ships/mmsi:${v.mmsi}" target="_blank" rel="noopener">Voir sur MarineTraffic ↗</a>
    ${fleetBtn}
  </div>
</div>`;
};
