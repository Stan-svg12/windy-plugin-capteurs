import { cardinal, parisTime } from './format';
import type { ChartKind, HistPoint, ModelSeries } from './types';

/**
 * Graphique 24 h de la fiche capteur, en deux panneaux :
 *  - force : vent moyen, rafales (zone entre les deux), et prévisions des modèles (AROME HD, ECMWF) en pointillés,
 *    prolongées de 6 h dans le futur ;
 *  - direction : en degrés réels (axe centré sur la direction moyenne), mesures et modèle AROME.
 * Un curseur (survol à la souris, doigt sur mobile) affiche les valeurs exactes à l'heure pointée.
 */

const CW = 320;
const CL = 30; // marge gauche (graduations)
const CR = 8;
// Mise en page : normale (ordinateur) ou compacte (téléphone)
const LAYOUT = {
    full: { F_TOP: 20, F_BOT: 158, D_TOP: 190, D_BOT: 252, CH: 258 },
    compact: { F_TOP: 18, F_BOT: 112, D_TOP: 140, D_BOT: 186, CH: 190 },
};

const MODEL_STYLE: Record<string, { cls: string; label: string }> = {
    arome: { cls: 'ma', label: 'AROME HD' },
    ecmwf: { cls: 'me', label: 'ECMWF' },
};

const circMean = (ds: number[]) => {
    const sx = ds.reduce((a, d) => a + Math.sin((d * Math.PI) / 180), 0);
    const cx = ds.reduce((a, d) => a + Math.cos((d * Math.PI) / 180), 0);
    return ((Math.atan2(sx, cx) * 180) / Math.PI + 360) % 360;
};
const rel = (d: number, mean: number) => ((d - mean + 540) % 360) - 180;
const norm = (d: number) => ((Math.round(d) % 360) + 360) % 360;

export const chartHtml = (
    pts: HistPoint[],
    kind: ChartKind,
    nowS: number,
    replayTs: number | null,
    models: ModelSeries | null,
    modelNames: Record<string, string>,
    compact = false,
): string => {
    const { F_TOP, F_BOT, D_TOP, D_BOT, CH } = LAYOUT[compact ? 'compact' : 'full'];
    const waves = kind === 'waves';
    const t0 = nowS - 24 * 3600;
    const mods = !waves && models ? models : null;
    const t1 = mods ? nowS + 6 * 3600 : nowS;
    const x = (t: number) => CL + ((t - t0) / (t1 - t0)) * (CW - CL - CR);
    const P = pts.filter(p => p.t >= t0 && p.t <= nowS + 600);

    const mWindow = (key: string) => {
        if (!mods || !mods.series[key]) {
            return [] as { t: number; ws: number | null; wg: number | null; wd: number | null }[];
        }
        return mods.t
            .map((t, i) => ({ t, ...mods.series[key][i] }))
            .filter(p => p.t >= t0 - 3600 && p.t <= t1 + 3600);
    };
    const modelKeys = mods ? Object.keys(mods.series) : [];
    const mPts: Record<string, ReturnType<typeof mWindow>> = {};
    modelKeys.forEach(k => (mPts[k] = mWindow(k)));

    // ------------------------------------------------------------- panneau force
    const vals: number[] = [];
    P.forEach(p => {
        const a = waves ? p.hs : p.ws;
        const b = waves ? null : p.wg;
        if (a !== null) vals.push(a);
        if (b !== null) vals.push(b);
    });
    modelKeys.forEach(k => mPts[k].forEach(p => p.ws !== null && p.t >= t0 && p.t <= t1 && vals.push(p.ws)));
    const step = waves ? 0.5 : Math.max(...vals, 0) > 40 ? 10 : 5;
    const ymax = Math.max(waves ? 1 : 10, Math.ceil((Math.max(...vals, 0) + (waves ? 0.1 : 1)) / step) * step);
    const y = (v: number) => F_BOT - (v / ymax) * (F_BOT - F_TOP);

    const line = (arr: { t: number; v: number | null }[], maxGap: number) => {
        let d = '';
        let prev: number | null = null;
        for (const p of arr) {
            if (p.v === null) {
                prev = null;
                continue;
            }
            const pen = prev !== null && p.t - prev <= maxGap;
            d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
            prev = p.t;
        }
        return d;
    };
    const gap = 3600;
    const out: string[] = [];

    // fond futur
    if (t1 > nowS) {
        out.push(`<rect x="${x(nowS)}" y="${F_TOP}" width="${x(t1) - x(nowS)}" height="${D_BOT - F_TOP}" class="fut"/>`);
    }
    // grille horizontale + graduations
    for (let v = 0; v <= ymax + 1e-9; v += step) {
        out.push(`<line x1="${CL}" x2="${CW - CR}" y1="${y(v)}" y2="${y(v)}" class="g${v === 0 ? ' g0' : ''}"/>`);
        out.push(`<text x="${CL - 4}" y="${y(v) + 3}" class="ly">${waves ? v.toFixed(1) : v}</text>`);
    }
    out.push(`<text x="${CL - 4}" y="${F_TOP - 9}" class="ly u">${waves ? 'm' : 'nd'}</text>`);
    // grille verticale toutes les 3 h (heures rondes de Paris)
    const first = Math.ceil(t0 / 10800) * 10800;
    for (let t = first; t <= t1; t += 10800) {
        out.push(`<line x1="${x(t)}" x2="${x(t)}" y1="${F_TOP}" y2="${D_BOT}" class="g"/>`);
        out.push(`<text x="${x(t)}" y="${F_BOT + 12}" class="lx">${parisTime(t).replace(':00', 'h')}</text>`);
    }
    // rafales : zone entre moyen et rafales
    if (!waves) {
        const seg: string[] = [];
        let cur: HistPoint[] = [];
        const flush = () => {
            if (cur.length >= 2) {
                const top = cur.map(p => `${x(p.t).toFixed(1)},${y(p.wg as number).toFixed(1)}`).join(' ');
                const bot = [...cur].reverse().map(p => `${x(p.t).toFixed(1)},${y(p.ws as number).toFixed(1)}`).join(' ');
                seg.push(`<polygon points="${top} ${bot}" class="gz"/>`);
            }
            cur = [];
        };
        P.forEach(p => {
            if (p.ws === null || p.wg === null || (cur.length && p.t - cur[cur.length - 1].t > gap)) {
                flush();
            }
            if (p.ws !== null && p.wg !== null) cur.push(p);
        });
        flush();
        out.push(...seg);
    }
    // modèles
    modelKeys.forEach(k => {
        const st = MODEL_STYLE[k] || { cls: 'me', label: k };
        out.push(`<path d="${line(mPts[k].map(p => ({ t: p.t, v: p.ws })), 2 * 3600)}" class="${st.cls}"/>`);
    });
    // mesures
    if (!waves) {
        out.push(`<path d="${line(P.map(p => ({ t: p.t, v: p.wg })), gap)}" class="b"/>`);
    }
    out.push(`<path d="${line(P.map(p => ({ t: p.t, v: waves ? p.hs : p.ws })), gap)}" class="a"/>`);
    // maintenant / rejeu
    out.push(`<line x1="${x(nowS)}" x2="${x(nowS)}" y1="${F_TOP}" y2="${D_BOT}" class="now"/>`);
    if (t1 > nowS) {
        out.push(`<text x="${x(nowS) + 3}" y="${F_TOP + 8}" class="lf">prévision →</text>`);
    }
    if (replayTs !== null && replayTs >= t0 && replayTs <= t1) {
        out.push(`<line x1="${x(replayTs)}" x2="${x(replayTs)}" y1="${F_TOP}" y2="${D_BOT}" class="rep"/>`);
    }

    // ------------------------------------------------------------- panneau direction
    const dirOf = (p: HistPoint) => (waves ? p.mwd : p.wd);
    const dObs = P.filter(p => dirOf(p) !== null);
    const aro = mPts.arome || [];
    const allDirs = [...dObs.map(p => dirOf(p) as number), ...aro.filter(p => p.wd !== null && p.t >= t0 && p.t <= t1).map(p => p.wd as number)];
    let dirMeta: { mean: number; lo: number; hi: number } | null = null;
    out.push(`<text x="${CL}" y="${D_TOP - 5}" class="lt">${waves ? 'Provenance de la houle' : 'Direction du vent (provenance)'}</text>`);
    if (allDirs.length) {
        const mean = circMean(allDirs);
        const rs = allDirs.map(d => rel(d, mean));
        let lo = Math.min(...rs);
        let hi = Math.max(...rs);
        const span = Math.max(40, hi - lo + 10);
        const mid = (hi + lo) / 2;
        const dstep = span > 120 ? 45 : span > 60 ? 30 : 15;
        // graduations sur des valeurs rondes en degrés réels
        const absLo = Math.floor((mean + mid - span / 2) / dstep) * dstep;
        const absHi = Math.ceil((mean + mid + span / 2) / dstep) * dstep;
        lo = absLo - mean;
        hi = absHi - mean;
        dirMeta = { mean, lo, hi };
        // haut = plus à droite (sens horaire)
        const yd = (r: number) => D_BOT - ((r - lo) / (hi - lo)) * (D_BOT - D_TOP);
        let lastCard = '';
        for (let r = lo; r <= hi + 1e-9; r += dstep) {
            const deg = norm(mean + r);
            const card = cardinal(deg);
            out.push(`<line x1="${CL}" x2="${CW - CR}" y1="${yd(r)}" y2="${yd(r)}" class="g"/>`);
            out.push(`<text x="${CL - 4}" y="${yd(r) + 3}" class="ly">${deg}°</text>`);
            if (card !== lastCard) {
                out.push(`<text x="${CW - CR - 2}" y="${yd(r) - 2}" class="lc">${card}</text>`);
            }
            lastCard = card;
        }
        if (aro.length) {
            let d = '';
            let prev: { t: number; r: number } | null = null;
            for (const p of aro) {
                if (p.wd === null || p.t < t0 || p.t > t1) {
                    prev = null;
                    continue;
                }
                const r = rel(p.wd, mean);
                const pen = prev && p.t - prev.t <= 7200 && Math.abs(r - prev.r) < 90;
                d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${yd(r).toFixed(1)}`;
                prev = { t: p.t, r };
            }
            out.push(`<path d="${d}" class="ma"/>`);
        }
        dObs.forEach(p => {
            const r = rel(dirOf(p) as number, mean);
            out.push(`<circle cx="${x(p.t).toFixed(1)}" cy="${yd(r).toFixed(1)}" r="2" class="dir"/>`);
        });
    } else {
        out.push(`<text x="${(CL + CW) / 2}" y="${(D_TOP + D_BOT) / 2}" class="lx">pas de direction mesurée</text>`);
    }

    // ------------------------------------------------------------- curseur
    out.push(
        `<g class="hv" style="display:none"><line class="hl" x1="0" x2="0" y1="${F_TOP}" y2="${D_BOT}"/><rect class="hb" x="0" y="${
            F_TOP + 2
        }" rx="3" width="10" height="10"/><text class="ht" x="0" y="${F_TOP + 13}"></text></g>`,
        `<rect class="hz" x="${CL}" y="${F_TOP}" width="${CW - CL - CR}" height="${D_BOT - F_TOP}"/>`,
    );

    const data = {
        k: kind,
        t0,
        t1,
        L: CL,
        W: CW - CL - CR,
        p: P.map(p => [p.t, waves ? p.hs : p.ws, waves ? null : p.wg, dirOf(p)]),
        m: modelKeys.map(k => [modelNames[k] || MODEL_STYLE[k]?.label || k, mPts[k].map(p => [p.t, p.ws, p.wd])]),
    };
    const legendModels = modelKeys
        .map(k => `<i class="${(MODEL_STYLE[k] || { cls: 'me' }).cls}"></i>${modelNames[k] || MODEL_STYLE[k]?.label || k}`)
        .join(' ');
    const legend = waves
        ? '<i class="a"></i>hauteur significative <i class="dir"></i>provenance'
        : `<i class="a"></i>vent moyen <i class="b"></i>rafales <i class="dir"></i>direction ${legendModels}`;
    void dirMeta;
    return `<div class="cpt-chartbox"><svg class="cpt-chart" viewBox="0 0 ${CW} ${CH}" data-c='${JSON.stringify(data).replace(
        /'/g,
        '&#39;',
    )}'>${out.join('')}</svg><div class="cpt-chart__legend">${legend}</div>${
        compact ? '' : mods ? '<div class="cpt-chart__hint">Pointillés = modèles à la position du capteur (24 h passées + 6 h à venir). Passe le doigt ou la souris sur le graphique pour lire les valeurs.</div>' : '<div class="cpt-chart__hint">Passe le doigt ou la souris sur le graphique pour lire les valeurs.</div>'
    }</div>`;
};

/* ------------------------------------------------------------------ curseur interactif (délégué) */

const interp = (arr: any[], t: number, vi: number, maxGap: number): number | null => {
    for (let i = 1; i < arr.length; i++) {
        if (arr[i][0] >= t) {
            const a = arr[i - 1];
            const b = arr[i];
            if (b[0] - a[0] > maxGap || a[vi] === null || b[vi] === null) {
                return null;
            }
            const f = (t - a[0]) / (b[0] - a[0]);
            return a[vi] + (b[vi] - a[vi]) * f;
        }
    }
    return null;
};
const nearest = (arr: any[], t: number, maxGap: number) => {
    let best: any = null;
    for (const r of arr) {
        if (Math.abs(r[0] - t) <= maxGap && (!best || Math.abs(r[0] - t) < Math.abs(best[0] - t))) {
            best = r;
        }
    }
    return best;
};

const onMove = (ev: PointerEvent) => {
    const target = ev.target as Element | null;
    const svg = target && (target.closest ? target.closest('svg.cpt-chart') : null);
    if (!svg) {
        return;
    }
    let d: any;
    try {
        d = JSON.parse(svg.getAttribute('data-c') || '{}');
    } catch {
        return;
    }
    const ctm = (svg as SVGSVGElement).getScreenCTM();
    if (!ctm) {
        return;
    }
    const pt = (svg as SVGSVGElement).createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const sp = pt.matrixTransform(ctm.inverse());
    const xx = Math.max(d.L, Math.min(d.L + d.W, sp.x));
    const t = d.t0 + ((xx - d.L) / d.W) * (d.t1 - d.t0);
    const waves = d.k === 'waves';
    const lines: string[] = [parisTime(t)];
    const o = nearest(d.p, t, 1500);
    if (o) {
        if (waves) {
            lines.push(`Mesure ${o[1] === null ? '–' : o[1].toFixed(1)} m${o[3] === null ? '' : ` · ${Math.round(o[3])}° ${cardinal(o[3])}`}`);
        } else {
            lines.push(
                `Mesure ${o[1] === null ? '–' : Math.round(o[1])} nd, raf. ${o[2] === null ? '–' : Math.round(o[2])}${
                    o[3] === null ? '' : ` · ${Math.round(o[3])}° ${cardinal(o[3])}`
                }`,
            );
        }
    } else if (t <= d.t0 + (d.t1 - d.t0) && d.p.length && t < d.p[d.p.length - 1][0] + 1500) {
        lines.push('Pas de mesure');
    }
    for (const [name, arr] of d.m || []) {
        const ws = interp(arr, t, 1, 7200);
        const near = nearest(arr, t, 1800);
        if (ws !== null) {
            lines.push(`${name} ${Math.round(ws)} nd${near && near[2] !== null ? ` · ${Math.round(near[2])}°` : ''}`);
        }
    }
    const g = svg.querySelector('g.hv') as SVGGElement | null;
    if (!g) {
        return;
    }
    g.style.display = '';
    const hl = g.querySelector('.hl') as SVGLineElement;
    hl.setAttribute('x1', String(xx));
    hl.setAttribute('x2', String(xx));
    const txt = g.querySelector('.ht') as SVGTextElement;
    txt.innerHTML = lines
        .map((l, i) => `<tspan x="0" dy="${i ? 11 : 0}"${i === 0 ? ' class="h0"' : ''}>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</tspan>`)
        .join('');
    const bw = Math.max(...lines.map(l => l.length)) * 5.2 + 10;
    const bh = lines.length * 11 + 6;
    const left = xx + bw + 8 > d.L + d.W ? xx - bw - 6 : xx + 6;
    const rect = g.querySelector('.hb') as SVGRectElement;
    rect.setAttribute('x', String(left));
    rect.setAttribute('width', String(bw));
    rect.setAttribute('height', String(bh));
    txt.setAttribute('transform', `translate(${left + 5},0)`);
};

const onLeave = (ev: PointerEvent) => {
    const target = ev.target as Element | null;
    if (target && target.classList && target.classList.contains('hz') && ev.pointerType === 'mouse') {
        const g = target.parentElement?.querySelector('g.hv') as SVGGElement | null;
        if (g) {
            g.style.display = 'none';
        }
    }
};

let attached = 0;
export const attachChartCursor = () => {
    if (attached++ === 0) {
        document.addEventListener('pointermove', onMove, { passive: true });
        document.addEventListener('pointerdown', onMove, { passive: true });
        document.addEventListener('pointerout', onLeave, { passive: true });
    }
};
export const detachChartCursor = () => {
    if (--attached === 0) {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerdown', onMove);
        document.removeEventListener('pointerout', onLeave);
    }
};
