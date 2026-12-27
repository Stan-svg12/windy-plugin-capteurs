import type { Shown } from './data';
import { ago, cardinal, escapeHtml, kn, parisDayTime, parisTime, signed, waveColor, windColor } from './format';
import type { ChartKind, HistPoint, Mode, Station, StationsFile } from './types';

interface Options {
    onSelect: (id: string | null) => void;
}

/** Valeur principale affichée selon le mode, et sa couleur */
export const mainValue = (v: Shown, mode: Mode): { val: number | null; dir: number | null; color: string; label: string } => {
    const val = mode === 'gust' ? v.wg : v.ws;
    return { val, dir: v.wd, color: windColor(val), label: val === null ? '' : `${Math.round(val)}` };
};

const isStale = (s: Station, v: Shown, nowMs: number) => !v.replay && nowMs / 1000 - v.t > s.stale_min * 60;

const markerHtml = (s: Station, v: Shown, mode: Mode, nowMs: number) => {
    const m = mainValue(v, mode);
    // La flèche indique où va le vent (ou la houle) : direction d'origine + 180°
    const rot = m.dir === null ? null : (m.dir + 180) % 360;
    const arrow =
        rot === null
            ? '<circle r="5" />'
            : `<g transform="rotate(${rot.toFixed(0)})"><path d="M0,-15 L7,6 L0,1.5 L-7,6 Z" /></g>`;
    const cls = ['cpt-m', s.prio ? 'cpt-m--prio' : '', s.offshore ? 'cpt-m--off' : '', isStale(s, v, nowMs) ? 'cpt-m--stale' : '']
        .filter(Boolean)
        .join(' ');
    return `<div class="${cls}" style="--c:${m.color}"><svg viewBox="-18 -18 36 36" width="36" height="36">${arrow}</svg><span>${escapeHtml(
        m.label,
    )}</span></div>`;
};

/** Marqueur houle : pastille ronde bleu nuit, train de 3 chevrons orienté vers où va la houle, étiquette « 〰 2.8 m » */
const waveMarkerHtml = (s: Station, v: Shown, nowMs: number) => {
    const hs = v.hs as number;
    const c = waveColor(hs);
    const rot = v.mwd === null ? null : (v.mwd + 180) % 360;
    const chev = (y: number) => `<path d="M-6,${y + 4} L0,${y - 2} L6,${y + 4}" />`;
    const inner = rot === null ? '<circle r="3" class="dot" />' : `<g transform="rotate(${rot.toFixed(0)})">${chev(-9)}${chev(-3)}${chev(3)}</g>`;
    const cls = ['cpt-w', s.offshore ? 'cpt-w--off' : '', isStale(s, v, nowMs) ? 'cpt-m--stale' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" style="--c:${c}"><svg viewBox="-18 -18 36 36" width="36" height="36"><circle r="13" class="ring" />${inner}</svg><span>〰 ${hs.toFixed(
        1,
    )}<small>m</small></span></div>`;
};

export class SensorLayer {
    private map: any;
    private opts: Options;
    private markers = new Map<string, any>();
    private popup: any = null;
    private last: { stations: Station[]; mode: Mode; valuesFor: (s: Station) => Shown | null } | null = null;
    private onZoom = () => {
        if (this.last) {
            this.update(this.last.stations, this.last.mode, this.last.valuesFor);
        }
    };
    selectedId: string | null = null;

    constructor(map: any, opts: Options) {
        this.map = map;
        this.opts = opts;
        this.map.on('zoomend', this.onZoom);
    }

    /** Met à jour tous les marqueurs. valuesFor renvoie null pour masquer un capteur. */
    update(stations: Station[], mode: Mode, valuesFor: (s: Station) => Shown | null, nowMs = Date.now()) {
        this.last = { stations, mode, valuesFor };
        const seen = new Set<string>();
        // Désencombrement : on place d'abord le capteur sélectionné, puis Windmorbihan, le large, et les plus forts ;
        // un capteur à moins de 34 px d'un capteur déjà placé attend qu'on zoome
        type Cand = { key: string; s: Station; v: Shown; wave: boolean; below: boolean; val: number; fresh: boolean };
        const cands: Cand[] = [];
        for (const s of stations) {
            const v = valuesFor(s);
            if (!v) {
                continue;
            }
            const fresh = !isStale(s, v, nowMs);
            const wv = mainValue(v, mode).val;
            if (wv !== null) {
                cands.push({ key: s.id, s, v, wave: false, below: false, val: wv, fresh });
            }
            if (v.hs !== null) {
                // Houle toujours affichée ; si le capteur mesure aussi le vent, la pastille houle se met juste en dessous
                cands.push({ key: `${s.id}~h`, s, v, wave: true, below: wv !== null, val: v.hs * 10, fresh });
            }
        }
        cands
            .sort(
                (a, b) =>
                    Number(b.s.id === this.selectedId) - Number(a.s.id === this.selectedId) ||
                    Number(!!b.s.prio) - Number(!!a.s.prio) ||
                    Number(b.fresh) - Number(a.fresh) ||
                    Number(!!b.s.offshore) - Number(!!a.s.offshore) ||
                    b.val - a.val,
            );
        const placed: { x: number; y: number }[] = [];
        const minPx = 34;
        const OFFSET = 48; // px sous le marqueur vent
        for (const { key, s, v, wave, below, val } of cands) {
            const pt = this.map.latLngToContainerPoint([s.lat, s.lon]);
            if (below) {
                pt.y += OFFSET;
            }
            if (s.id !== this.selectedId && placed.some(p => Math.abs(p.x - pt.x) < minPx && Math.abs(p.y - pt.y) < minPx)) {
                continue;
            }
            placed.push({ x: pt.x, y: pt.y });
            seen.add(key);
            const html = wave ? waveMarkerHtml(s, v, nowMs) : markerHtml(s, v, mode, nowMs);
            const icon = L.divIcon({ className: 'cpt-icon', html, iconSize: [44, 44], iconAnchor: [22, below ? 22 - OFFSET : 22] });
            const z = (s.prio ? 2000 : 0) + Math.round(val * 10) - (wave ? 500 : 0);
            const existing = this.markers.get(key);
            if (existing) {
                if (existing._cptHtml !== html) {
                    existing.setIcon(icon);
                    existing._cptHtml = html;
                }
                existing.setZIndexOffset(z);
            } else {
                const mk: any = L.marker([s.lat, s.lon], { icon, zIndexOffset: z, riseOnHover: true, title: s.name });
                mk._cptHtml = html;
                mk.on('click', () => this.opts.onSelect(s.id));
                mk.addTo(this.map);
                this.markers.set(key, mk);
            }
        }
        for (const [id, mk] of this.markers) {
            if (!seen.has(id)) {
                this.map.removeLayer(mk);
                this.markers.delete(id);
            }
        }
    }

    has(id: string) {
        return this.markers.has(id) || this.markers.has(`${id}~h`);
    }

    openPopup(s: Station, html: string) {
        this.selectedId = s.id;
        if (!this.popup) {
            this.popup = L.popup({ maxWidth: 320, minWidth: 260, autoPanPadding: [30, 30], className: 'cpt-popup' });
            this.popup.on('remove', () => {
                if (this.selectedId) {
                    this.selectedId = null;
                    this.opts.onSelect(null);
                }
            });
        }
        this.popup.setLatLng([s.lat, s.lon]).setContent(html);
        if (!this.map.hasLayer(this.popup)) {
            this.popup.openOn(this.map);
        }
    }

    /** Bulle pour un autre objet que les capteurs (navire) */
    openAt(id: string, lat: number, lon: number, html: string) {
        this.openPopup({ id, lat, lon } as Station, html);
    }

    setPopupContent(html: string) {
        if (this.popup && this.map.hasLayer(this.popup)) {
            this.popup.setContent(html);
        }
    }

    closePopup() {
        this.selectedId = null;
        if (this.popup && this.map.hasLayer(this.popup)) {
            this.map.closePopup(this.popup);
        }
    }

    destroy() {
        this.map.off('zoomend', this.onZoom);
        this.closePopup();
        for (const mk of this.markers.values()) {
            this.map.removeLayer(mk);
        }
        this.markers.clear();
    }
}

/* ------------------------------------------------------------------ fiche du capteur */

export interface PopupContext {
    file: StationsFile;
    shown: Shown;
    mode: Mode;
    hist: HistPoint[] | null; // null = pas encore chargé
    histError: boolean;
    windyModel: { ws: number; wd: number; name: string } | null;
    replayTs: number | null; // epoch s
    nowMs: number;
}

const trendHtml = (s: Station) => {
    const t = s.trend;
    if (!t) {
        return '';
    }
    const parts: string[] = [];
    if (typeof t.dws === 'number') {
        if (Math.abs(t.dws) < 1) {
            parts.push('vent stable');
        } else {
            parts.push(`${t.dws > 0 ? '↗ forcit' : '↘ mollit'} ${signed(t.dws)} nd`);
        }
    }
    if (typeof t.dwd === 'number') {
        if (Math.abs(t.dwd) < 5) {
            parts.push('direction stable');
        } else {
            parts.push(`tourne à ${t.dwd > 0 ? 'droite ↻' : 'gauche ↺'} ${Math.abs(t.dwd)}°`);
        }
    }
    return parts.length ? `<div class="cpt-pop__trend"><b>Sur 1 h</b> · ${parts.join(' · ')}</div>` : '';
};

const modelsHtml = (s: Station, ctx: PopupContext) => {
    if (ctx.shown.replay) {
        return '';
    }
    const rows: string[] = [];
    const obsWs = ctx.shown.ws;
    if (ctx.windyModel && obsWs !== null && !ctx.shown.replay) {
        const d = obsWs - ctx.windyModel.ws;
        rows.push(
            `<tr><td>Carte Windy <small>${escapeHtml(ctx.windyModel.name)}</small></td><td>${kn(ctx.windyModel.ws)}</td><td class="${
                Math.abs(d) >= 3 ? 'warn' : ''
            }">${signed(d, 0)} nd</td><td></td></tr>`,
        );
    }
    for (const [key, m] of Object.entries(s.models || {})) {
        const name = ctx.file.models?.names?.[key] || key;
        const d = obsWs !== null && !ctx.shown.replay ? obsWs - m.ws : null;
        rows.push(
            `<tr><td>${escapeHtml(name)}</td><td>${kn(m.ws)}</td><td class="${d !== null && Math.abs(d) >= 3 ? 'warn' : ''}">${
                d === null ? '' : `${signed(d, 0)} nd`
            }</td><td>${m.bias === null ? '<small>–</small>' : `${signed(m.bias)} nd`}</td></tr>`,
        );
    }
    if (!rows.length) {
        return '';
    }
    return `<table class="cpt-pop__models"><tr><th>Modèle</th><th>Prévu</th><th>Écart</th><th>Biais 24 h</th></tr>${rows.join(
        '',
    )}</table><div class="cpt-pop__hint">Écart = mesuré − prévu maintenant. Biais 24 h = écart moyen sur la journée écoulée : un biais positif veut dire que le modèle sous-estime ici.</div>`;
};

/** Courbe SVG des 24 dernières heures : vent moyen, rafales et direction (ou vagues) */
export const chartSvg = (pts: HistPoint[], mode: ChartKind, nowS: number, replayTs: number | null) => {
    const W = 280;
    const H = 124;
    const top = 26;
    const bottom = 16;
    const t1 = nowS;
    const t0 = t1 - 24 * 3600;
    const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
    const waves = mode === 'waves';
    const valsA = pts.map(p => (waves ? p.hs : p.ws));
    const valsB = waves ? [] : pts.map(p => p.wg);
    const max = Math.max(waves ? 1 : 10, ...(valsA.filter(v => v !== null) as number[]), ...(valsB.filter(v => v !== null) as number[]));
    const ymax = waves ? Math.ceil(max * 2) / 2 : Math.ceil(max / 5) * 5;
    const y = (v: number) => H - bottom - (v / ymax) * (H - bottom - top);
    const path = (vals: (number | null)[]) => {
        let d = '';
        let pen = false;
        pts.forEach((p, i) => {
            const v = vals[i];
            if (v === null || p.t < t0) {
                pen = false;
                return;
            }
            d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
            pen = true;
        });
        return d;
    };
    const grid: string[] = [];
    for (let h = 0; h <= 24; h += 6) {
        const t = t0 + h * 3600;
        grid.push(
            `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${H - bottom}" class="g"/><text x="${Math.min(W - 14, Math.max(14, x(t)))}" y="${
                H - 3
            }" class="lx">${parisTime(t)}</text>`,
        );
    }
    const yl = `<text x="2" y="${top + 8}" class="ly">${ymax}${waves ? ' m' : ' nd'}</text>`;
    // Direction : bande du haut, échelle resserrée sur la plage observée (haut = vent plus à droite)
    const dpts = pts.filter(p => (waves ? p.mwd : p.wd) !== null && p.t >= t0);
    let dirs = '';
    let dirLabel = '';
    if (dpts.length) {
        const ds = dpts.map(p => (waves ? p.mwd : p.wd) as number);
        const sx = ds.reduce((a, d) => a + Math.sin((d * Math.PI) / 180), 0);
        const cx = ds.reduce((a, d) => a + Math.cos((d * Math.PI) / 180), 0);
        const mean = ((Math.atan2(sx, cx) * 180) / Math.PI + 360) % 360;
        const rel = ds.map(d => ((d - mean + 540) % 360) - 180);
        let lo = Math.min(...rel) - 5;
        let hi = Math.max(...rel) + 5;
        if (hi - lo < 30) {
            const mid = (hi + lo) / 2;
            lo = mid - 15;
            hi = mid + 15;
        }
        const yd = (r: number) => top - 3 - ((r - lo) / (hi - lo)) * (top - 6);
        dirs = dpts.map((p, i) => `<circle cx="${x(p.t).toFixed(1)}" cy="${yd(rel[i]).toFixed(1)}" r="1.5" class="dir"/>`).join('');
        const deg = (r: number) => `${Math.round((mean + r + 360) % 360)}°`;
        dirLabel = `<text x="${W - 2}" y="8" class="ld">${deg(hi - 5)}</text><text x="${W - 2}" y="${top - 1}" class="ld">${deg(lo + 5)}</text>`;
    }
    const rep =
        replayTs !== null && replayTs >= t0
            ? `<line x1="${x(replayTs)}" x2="${x(replayTs)}" y1="0" y2="${H - bottom}" class="rep"/>`
            : '';
    return `<svg class="cpt-chart" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none">
  ${grid.join('')}${yl}
  <path d="${path(valsA)}" class="a"/>
  ${waves ? '' : `<path d="${path(valsB)}" class="b"/>`}
  ${dirs}${dirLabel}${rep}
</svg>
<div class="cpt-chart__legend">${
        waves
            ? '<i class="a"></i>hauteur significative <i class="dir"></i>provenance (bande du haut)'
            : '<i class="a"></i>vent moyen <i class="b"></i>rafales <i class="dir"></i>direction (haut = plus à droite)'
    }</div>`;
};

export const popupHtml = (s: Station, ctx: PopupContext): string => {
    const src = ctx.file.sources[s.src];
    const v = ctx.shown;
    const stale = !v.replay && ctx.nowMs / 1000 - v.t > s.stale_min * 60;
    const when = v.replay
        ? `<span class="cpt-pop__rep">Rejeu · ${parisDayTime(v.t)}</span>`
        : `${ago(v.t, ctx.nowMs)} · ${parisTime(v.t)}${stale ? ' <span class="cpt-pop__stale">mesure ancienne</span>' : ''}`;
    const wind =
        v.ws !== null
            ? `<div class="cpt-pop__big">
  <div><b style="color:${windColor(v.ws)}">${Math.round(v.ws)}</b><small>nd</small><span>vent moyen</span></div>
  <div><b style="color:${windColor(v.wg)}">${v.wg === null ? '–' : Math.round(v.wg)}</b><small>nd</small><span>rafales</span></div>
  <div><b>${v.wd === null ? '–' : `${Math.round(v.wd)}°`}</b><small>${cardinal(v.wd)}</small><span>direction</span></div>
</div>`
            : '';
    const waves =
        v.hs !== null
            ? `<div class="cpt-pop__big cpt-pop__big--waves">
  <div><b style="color:${waveColor(v.hs)}">${v.hs.toFixed(1)}</b><small>m</small><span>vagues (Hs)</span></div>
  <div><b>${v.tp === null ? '–' : v.tp.toFixed(0)}</b><small>s</small><span>période</span></div>
  <div><b>${v.mwd === null ? '–' : `${Math.round(v.mwd)}°`}</b><small>${cardinal(v.mwd)}</small><span>provenance</span></div>
</div>`
            : '';
    const chart =
        ctx.hist === null
            ? `<div class="cpt-pop__msg">${ctx.histError ? 'Courbe indisponible pour le moment.' : 'Chargement de la courbe…'}</div>`
            : ctx.hist.length >= 2
              ? chartSvg(ctx.hist, v.ws === null && v.hs !== null ? 'waves' : 'wind', ctx.nowMs / 1000, ctx.replayTs) +
                (v.ws !== null && v.hs !== null ? chartSvg(ctx.hist, 'waves', ctx.nowMs / 1000, ctx.replayTs) : '')
              : '<div class="cpt-pop__msg">Pas encore assez de mesures pour tracer la courbe.</div>';
    const links = [
        s.url ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">Page du capteur ↗</a>` : '',
        s.cam ? `<a href="${escapeHtml(s.cam.url)}" target="_blank" rel="noopener">📷 Webcam ${escapeHtml(s.cam.name)} ↗</a>` : '',
    ]
        .filter(Boolean)
        .join('');
    return `<div class="cpt-pop">
  <div class="cpt-pop__head"><b>${escapeHtml(s.name)}</b>${s.prio ? '<span class="cpt-badge">prioritaire</span>' : ''}</div>
  <div class="cpt-pop__sub">${escapeHtml(src ? src.name : s.src)}${s.offshore ? ' · au large' : ''} · ${when}</div>
  ${wind}${waves}
  ${v.replay ? '' : trendHtml(s)}
  ${modelsHtml(s, ctx)}
  ${chart}
  ${links ? `<div class="cpt-pop__links">${links}</div>` : ''}
</div>`;
};
