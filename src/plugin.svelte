{#if isMobileOrTablet}
    <section class="cpt cpt--mobile">
        <div class="cpt-modes">
            {#each MODES as m (m.key)}
                <button class:active={mode === m.key} on:click={() => setMode(m.key)}>{m.icon} {m.label}</button>
            {/each}
        </div>
        {#if AIS_ENABLED}
        <div class="cpt-modes cpt-modes--small">
            {#each SHIP_MODES as m (m.key)}
                <button class:active={shipMode === m.key} on:click={() => setShipMode(m.key)}>⛵ {m.label}</button>
            {/each}
        </div>
        {/if}
        <div class="cpt-status">
            {#if replayTs !== null}
                <span class="cpt-rep">Rejeu · {parisDayTime(replayTs)}</span>
                <button class="cpt-link" on:click={backToLive}>Direct</button>
            {:else if file}
                Mesures de {parisTime(file.updated)} · {visibleCount} capteurs
            {:else if error}
                {error}
            {:else}
                Chargement des capteurs…
            {/if}
        </div>
    </section>
{:else}
    <section class="plugin__content cpt">
        <div class="plugin__title plugin__title--chevron-back" on:click={() => bcast.emit('rqstOpen', 'menu')}>
            Capteurs en direct
        </div>

        <div class="cpt-modes">
            {#each MODES as m (m.key)}
                <button class:active={mode === m.key} on:click={() => setMode(m.key)}>{m.icon} {m.label}</button>
            {/each}
        </div>

        <div class="cpt-status">
            {#if replayTs !== null}
                <div class="cpt-rep">
                    Rejeu des mesures · {parisDayTime(replayTs)}
                    <button class="cpt-link" on:click={backToLive}>Revenir au direct</button>
                </div>
                {#if historyLoading}<div class="cpt-muted">Chargement de l'historique…</div>{/if}
            {:else if file}
                Mesures de {parisTime(file.updated)} (heure de Paris) · {visibleCount} capteurs affichés
            {:else if error}
                <span class="cpt-err">{error}</span>
            {:else}
                Chargement des capteurs…
            {/if}
        </div>

        <div class="cpt-legend">
            {#each LEGENDS.wind as l}
                <span><i style="background:{l.color}" />{l.label}</span>
            {/each}
        </div>
        <div class="cpt-legend">
            <span class="cpt-legend__w">〰 Houle</span>
            {#each LEGENDS.waves as l}
                <span><i class="round" style="background:{l.color}" />{l.label}</span>
            {/each}
        </div>
        <div class="cpt-muted">Flèche pleine = vent (vers où il va). Pastille ronde à chevrons = houle, toujours affichée (chevrons orientés vers où va la houle).</div>

        {#if AIS_ENABLED}
        <h3>Bateaux (AIS)</h3>
        <div class="cpt-modes cpt-modes--small">
            {#each SHIP_MODES as m (m.key)}
                <button class:active={shipMode === m.key} on:click={() => setShipMode(m.key)}>{m.label}</button>
            {/each}
        </div>
        {#if shipMode !== 'none'}
            {#if !vfile}
                <div class="cpt-muted">{vError || 'AIS pas encore branché (clé aisstream à ajouter).'}</div>
            {:else}
                <div class="cpt-muted">
                    {vfile.vessels.length} navires suivis · positions de {parisTime(vfile.updated)}
                </div>
                <input
                    class="cpt-search"
                    type="search"
                    placeholder="Chercher un bateau : nom ou MMSI"
                    bind:value={query}
                />
                {#if results.length}
                    <div class="cpt-list">
                        {#each results as v (v.mmsi)}
                            <div class="cpt-row">
                                <button class="cpt-row__name cpt-link-btn" on:click={() => focusVessel(v.mmsi)}>
                                    {v.name || 'Sans nom'} <small>{v.mmsi}</small>
                                </button>
                                {#if fleetFile[v.mmsi]}
                                    <span class="cpt-muted">flotte</span>
                                {:else}
                                    <button class="cpt-link-btn" on:click={() => togglePersonal(v.mmsi)}>
                                        {personal.has(v.mmsi) ? '★' : '☆ suivre'}
                                    </button>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {:else if query.trim().length >= 2}
                    <div class="cpt-muted">Aucun bateau trouvé dans la zone en ce moment.</div>
                {/if}
                {#if fleetRows.length}
                    <div class="cpt-list cpt-list--fleet">
                        {#each fleetRows as r (r.mmsi)}
                            <div class="cpt-row" class:sel={selectedId === `ship:${r.mmsi}`}>
                                <button class="cpt-row__name cpt-link-btn" on:click={() => focusVessel(r.mmsi)} disabled={!r.v}>
                                    {r.name} <small>{r.group}</small>
                                </button>
                                <span class="cpt-row__val">{r.status}</span>
                                {#if r.personal}
                                    <button class="cpt-link-btn" title="Retirer" on:click={() => togglePersonal(r.mmsi)}>✕</button>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {/if}
            {/if}
        {/if}
        {/if}

        {#if prioList.length}
            <h3>Windmorbihan</h3>
            <div class="cpt-list">
                {#each prioList as s (s.id)}
                    <button class="cpt-row" class:sel={s.id === selectedId} on:click={() => select(s.id)}>
                        <span class="cpt-row__name">{s.name}</span>
                        <span class="cpt-row__val">{rowValue(s, mode)}</span>
                    </button>
                {/each}
            </div>
        {/if}

        {#if offshoreList.length}
            <h3>Au large</h3>
            <div class="cpt-list">
                {#each offshoreList as s (s.id)}
                    <button class="cpt-row" class:sel={s.id === selectedId} on:click={() => select(s.id)}>
                        <span class="cpt-row__name">{s.name}</span>
                        <span class="cpt-row__val">{rowValue(s, mode)}</span>
                    </button>
                {/each}
            </div>
        {/if}

        <h3>Sources</h3>
        {#if file}
            <ul class="cpt-sources">
                {#each sourceRows as r (r.key)}
                    <li>
                        <a href={r.url} target="_blank" rel="noopener">{r.name}</a>
                        <span class:cpt-err={r.state === 'err'} class:cpt-muted={r.state === 'off'}>{r.text}</span>
                    </li>
                {/each}
            </ul>
        {/if}

        <p class="cpt-help">
            Clique sur un capteur pour sa fiche : tendance sur 1 h, comparaison avec les modèles et courbe des 24 dernières
            heures. Remonte la frise Windy dans le passé pour rejouer les mesures. Sur sa zone, Windmorbihan est
            prioritaire : les capteurs d'autres réseaux à moins de 1,5 km sont masqués.
        </p>
    </section>
{/if}

<script lang="ts">
    import bcast from '@windy/broadcast';
    import { map } from '@windy/map';
    import { isMobileOrTablet } from '@windy/rootScope';
    import { getLatLonInterpolator } from '@windy/interpolator';
    import store from '@windy/store';
    import { wind2obj } from '@windy/utils';

    import { onDestroy, onMount } from 'svelte';

    import { HAS_REPO, HISTORY_MAX_AGE_MS, REPLAY_THRESHOLD_MS, STATIONS_POLL_MS, STORAGE_PREFIX } from './lib/config';
    import { histAt, liveValues, loadHistory, loadStations, replayValues } from './lib/data';
    import type { Shown } from './lib/data';
    import { SensorLayer, mainValue, popupHtml } from './lib/layer';
    import { attachChartCursor, detachChartCursor } from './lib/chart';
    import { parisDayTime, parisTime } from './lib/format';
    import { VesselLayer, loadVessels, searchVessels, vesselPopupHtml } from './lib/vessels';
    import type { ShipMode, VesselsFile } from './lib/vessels';
    import type { HistoryFile, Mode, Station, StationsFile } from './lib/types';

    const MODES: { key: Mode; label: string; icon: string }[] = [
        { key: 'wind', label: 'Vent', icon: '🌬️' },
        { key: 'gust', label: 'Rafales', icon: '💨' },
    ];

    const LEGENDS: Record<'wind' | 'waves', { color: string; label: string }[]> = {
        wind: [
            { color: '#8ecdf5', label: '< 7 nd' },
            { color: '#4fbf6a', label: '7-10' },
            { color: '#c4dc3a', label: '11-16' },
            { color: '#ffc93c', label: '17-21' },
            { color: '#ff8a3d', label: '22-27' },
            { color: '#e8403a', label: '28-33' },
            { color: '#b4229b', label: '34+' },
        ],
        waves: [
            { color: '#8ecdf5', label: '< 0,5 m' },
            { color: '#4fbf6a', label: '0,5-1,25' },
            { color: '#ffc93c', label: '1,25-2,5' },
            { color: '#ff8a3d', label: '2,5-4' },
            { color: '#e8403a', label: '4-6' },
            { color: '#b4229b', label: '6+' },
        ],
    };

    const readMode = (): Mode => {
        try {
            const m = localStorage.getItem(`${STORAGE_PREFIX}mode`);
            return m === 'gust' ? m : 'wind';
        } catch {
            return 'wind';
        }
    };

    let file: StationsFile | null = null;
    let error: string | null = null;
    let mode: Mode = readMode();
    let history: HistoryFile | null = null;
    let historyAt = 0;
    let historyLoading = false;
    let historyError = false;
    let selectedId: string | null = null;
    let replayTs: number | null = null;
    let layer: SensorLayer | null = null;
    let timers: ReturnType<typeof setInterval>[] = [];
    let tsListener: number | null = null;
    let pendingSelect: string | null = null;


    /* ---------------------------------------------------------------- bateaux (AIS) */
    /** AIS en pause (plus de source gratuite depuis la fermeture d'aisstream) : code gardé, interface masquée */
    const AIS_ENABLED = false;
    /** Téléphone ou petit écran : fiche capteur compacte */
    const COMPACT = isMobileOrTablet || (typeof window !== 'undefined' && window.innerWidth < 600);
    const SHIP_MODES: { key: ShipMode; label: string }[] = [
        { key: 'none', label: 'Aucun' },
        { key: 'all', label: 'Tous' },
        { key: 'fleet', label: 'Ma flotte' },
    ];
    const readShipMode = (): ShipMode => {
        try {
            const m = localStorage.getItem(`${STORAGE_PREFIX}ships`);
            return m === 'all' || m === 'fleet' ? m : 'none';
        } catch {
            return 'none';
        }
    };
    const readPersonal = (): Set<string> => {
        try {
            return new Set(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}fleet`) || '[]').map(String));
        } catch {
            return new Set();
        }
    };
    let shipMode: ShipMode = AIS_ENABLED ? readShipMode() : 'none';
    let personal: Set<string> = readPersonal();
    let vfile: VesselsFile | null = null;
    let vError: string | null = null;
    let vLayer: VesselLayer | null = null;
    let query = '';

    $: fleetFile = vfile ? vfile.fleet : {};
    $: fleetSet = new Set([...Object.keys(fleetFile), ...personal]);
    $: results = (vfile, searchVessels(vfile, query));
    $: fleetRows = vfile
        ? [...fleetSet].map(mmsi => {
              const v = vfile?.vessels.find(x => x.mmsi === mmsi) || null;
              const f = fleetFile[mmsi];
              const age = v ? Math.round((Date.now() / 1000 - v.t) / 60) : null;
              return {
                  mmsi,
                  v,
                  name: f?.name || v?.name || mmsi,
                  group: f?.group || 'perso',
                  personal: !f,
                  status: !v ? 'hors de portée' : `${v.sog === null ? '–' : v.sog.toFixed(1) + ' nd'} · ${age! < 60 ? age + ' min' : Math.round(age! / 60) + ' h'}`,
              };
          })
        : [];

    const refreshShips = () => vLayer?.update(vfile, shipMode, fleetSet);

    const setShipMode = (m: ShipMode) => {
        shipMode = m;
        try {
            localStorage.setItem(`${STORAGE_PREFIX}ships`, m);
        } catch {
            /* stockage indisponible */
        }
        if (m !== 'none' && !vfile) {
            refreshVessels();
        }
        refreshShips();
    };

    const togglePersonal = (mmsi: string) => {
        const next = new Set(personal);
        if (next.has(mmsi)) {
            next.delete(mmsi);
        } else {
            next.add(mmsi);
        }
        personal = next;
        try {
            localStorage.setItem(`${STORAGE_PREFIX}fleet`, JSON.stringify([...next]));
        } catch {
            /* stockage indisponible */
        }
        refreshShips();
        if (selectedId === `ship:${mmsi}`) {
            selectVessel(mmsi);
        }
    };

    const refreshVessels = async () => {
        if (shipMode === 'none' && vfile) {
            return;
        }
        try {
            vfile = await loadVessels();
            vError = null;
        } catch (e) {
            vError = 'Positions AIS indisponibles pour le moment.';
        }
        refreshShips();
        if (selectedId?.startsWith('ship:')) {
            selectVessel(selectedId.slice(5), false);
        }
    };

    const selectVessel = async (mmsi: string, withModel = true) => {
        const v = vfile?.vessels.find(x => x.mmsi === mmsi);
        if (!v || !layer || !vfile) {
            return;
        }
        selectedId = `ship:${mmsi}`;
        const ctx = {
            file: vfile,
            stations: file ? file.stations : [],
            inFleet: !!fleetFile[mmsi],
            inPersonal: personal.has(mmsi),
            windyModel: null as { ws: number; wd: number; name: string } | null,
            nowMs: Date.now(),
        };
        layer.openAt(selectedId, v.lat, v.lon, vesselPopupHtml(v, ctx));
        if (withModel) {
            ctx.windyModel = await windyModelAt({ lat: v.lat, lon: v.lon } as Station);
            if (selectedId === `ship:${mmsi}`) {
                layer.setPopupContent(vesselPopupHtml(v, ctx));
            }
        }
    };

    const focusVessel = (mmsi: string) => {
        const v = vfile?.vessels.find(x => x.mmsi === mmsi);
        if (!v) {
            return;
        }
        if (shipMode === 'none') {
            setShipMode(fleetSet.has(mmsi) ? 'fleet' : 'all');
        }
        map.setView([v.lat, v.lon], Math.max(map.getZoom(), 11));
        selectVessel(mmsi);
    };

    const onDocClick = (e: MouseEvent) => {
        const el = (e.target as HTMLElement | null)?.closest?.('[data-cpt-action]') as HTMLElement | null;
        if (!el) {
            return;
        }
        e.preventDefault();
        const mmsi = el.dataset.mmsi || '';
        if (el.dataset.cptAction === 'follow' || el.dataset.cptAction === 'unfollow') {
            togglePersonal(mmsi);
        }
    };

    const valuesFor = (s: Station): Shown | null => {
        if (s.dup) {
            return null;
        }
        if (replayTs !== null) {
            const p = history ? histAt(history.stations[s.id], replayTs) : null;
            return p ? replayValues(p) : null;
        }
        return liveValues(s);
    };

    const visible = (s: Station) => {
        const v = valuesFor(s);
        return !!v && (mainValue(v, mode).val !== null || v.hs !== null);
    };

    $: stations = file ? file.stations : [];
    // recalcul quand le mode, le rejeu ou l'historique changent
    $: visibleCount = (mode, replayTs, history, stations.filter(visible).length);
    $: prioList = (mode, replayTs, history, stations.filter(s => s.prio && visible(s)));
    $: offshoreList = (mode, replayTs, history, stations.filter(s => s.offshore && visible(s)));

    const rowValue = (s: Station, m: Mode) => {
        const v = valuesFor(s);
        if (!v) {
            return '–';
        }
        const val = m === 'gust' ? v.wg : v.ws;
        const parts: string[] = [];
        if (val !== null) {
            parts.push(`${Math.round(val)} nd${v.wd !== null ? ` · ${Math.round(v.wd)}°` : ''}`);
        }
        if (v.hs !== null) {
            parts.push(`〰 ${v.hs.toFixed(1)} m${v.mwd !== null ? ` · ${Math.round(v.mwd)}°` : ''}`);
        }
        return parts.length ? parts.join(' · ') : '–';
    };

    $: sourceRows = file
        ? Object.entries(file.sources).map(([key, info]) => {
              const st = file?.status?.[key];
              let text = 'non branchée';
              let state: 'ok' | 'err' | 'off' = 'off';
              if (st && st.ok && st.n > 0) {
                  text = key === 'openmeteo' ? `${st.n} capteurs comparés` : `${st.n} capteurs`;
                  state = 'ok';
              } else if (st && !st.ok) {
                  text = 'en échec';
                  state = 'err';
              } else if (key === 'meteofrance' || key === 'candhis') {
                  text = 'clé à ajouter';
              } else if (key === 'openmeteo') {
                  text = 'comparaison des modèles';
                  state = 'ok';
              }
              return { key, name: info.name, url: info.url, text, state };
          })
        : [];

    const refreshMarkers = () => {
        if (!layer || !file) {
            return;
        }
        layer.update(file.stations, mode, valuesFor);
    };

    const setMode = (m: Mode) => {
        mode = m;
        try {
            localStorage.setItem(`${STORAGE_PREFIX}mode`, m);
        } catch {
            /* stockage indisponible */
        }
        refreshMarkers();
        renderPopup();
    };

    const ensureHistory = async (force = false) => {
        if (historyLoading || (!force && history && Date.now() - historyAt < HISTORY_MAX_AGE_MS)) {
            return;
        }
        historyLoading = true;
        try {
            history = await loadHistory();
            historyAt = Date.now();
            historyError = false;
        } catch (e) {
            console.warn('[capteurs] Historique indisponible', e);
            historyError = true;
        } finally {
            historyLoading = false;
        }
    };

    /** Vent du modèle affiché sur la carte Windy, à la position du capteur (seulement près de l'heure actuelle) */
    const windyModelAt = async (s: Station): Promise<{ ws: number; wd: number; name: string } | null> => {
        try {
            if (store.get('overlay') !== 'wind') {
                return null;
            }
            const ts = Number(store.get('timestamp'));
            if (Math.abs(ts - Date.now()) > 90 * 60 * 1000) {
                return null;
            }
            const interpolate = await getLatLonInterpolator();
            if (!interpolate) {
                return null;
            }
            const values = await Promise.resolve(interpolate({ lat: s.lat, lon: s.lon }));
            if (!Array.isArray(values)) {
                return null;
            }
            const { dir, wind } = wind2obj(values as [number, number]);
            const product = String(store.get('product') || '').toUpperCase();
            return { ws: wind * 1.943844, wd: dir, name: product || 'Windy' };
        } catch {
            return null;
        }
    };

    let windyModel: { ws: number; wd: number; name: string } | null = null;

    const renderPopup = () => {
        if (!layer || !file || !selectedId || selectedId.startsWith('ship:')) {
            return;
        }
        const s = file.stations.find(x => x.id === selectedId);
        if (!s) {
            return;
        }
        const shown = valuesFor(s) || liveValues(s);
        const html = popupHtml(s, {
            file,
            shown,
            mode,
            hist: history ? history.stations[s.id] || [] : null,
            models: history ? history.models[s.id] || null : null,
            compact: COMPACT,
            histError: historyError,
            windyModel,
            replayTs,
            nowMs: Date.now(),
        });
        if (layer.selectedId === s.id) {
            layer.setPopupContent(html);
        } else {
            layer.openPopup(s, html);
        }
    };

    const select = async (id: string | null) => {
        selectedId = id;
        if (!id) {
            layer?.closePopup();
            return;
        }
        const s = file?.stations.find(x => x.id === id);
        if (!s) {
            pendingSelect = id;
            return;
        }
        windyModel = null;
        renderPopup();
        const [wm] = await Promise.all([windyModelAt(s), ensureHistory()]);
        if (selectedId !== id) {
            return;
        }
        windyModel = wm;
        renderPopup();
    };

    const onSelect = (id: string | null) => {
        if (id === null) {
            selectedId = null;
            return;
        }
        select(id);
    };
    const onSelectVessel = (mmsi: string) => selectVessel(mmsi);

    const refresh = async () => {
        if (!HAS_REPO) {
            error = 'Plugin non configuré (dépôt de données manquant).';
            return;
        }
        try {
            file = await loadStations();
            error = null;
            refreshMarkers();
            if (pendingSelect) {
                const id = pendingSelect;
                pendingSelect = null;
                select(id);
            } else {
                renderPopup();
            }
        } catch (e) {
            console.warn('[capteurs] Mesures indisponibles', e);
            if (!file) {
                error = 'Mesures indisponibles pour le moment, nouvel essai dans 3 min.';
            }
        }
    };

    /** Frise Windy : dans le passé (moins de 24 h), on rejoue les mesures de cette heure là */
    const onTimestamp = async (tsMs: number) => {
        const age = Date.now() - tsMs;
        if (age > REPLAY_THRESHOLD_MS && age < 24 * 3600 * 1000) {
            replayTs = Math.round(tsMs / 1000);
            await ensureHistory();
        } else {
            replayTs = null;
        }
        refreshMarkers();
        renderPopup();
    };

    const backToLive = () => {
        store.set('timestamp', Date.now());
    };

    export const onopen = (params?: { station?: string } | null) => {
        if (params && params.station) {
            select(decodeURIComponent(params.station));
        }
    };

    onMount(() => {
        attachChartCursor();
        layer = new SensorLayer(map, { onSelect, compact: COMPACT });
        if (AIS_ENABLED) {
            vLayer = new VesselLayer(map, { onSelect: onSelectVessel });
        }
        document.addEventListener('click', onDocClick, true);
        refresh();
        timers.push(setInterval(refresh, STATIONS_POLL_MS));
        if (AIS_ENABLED) {
            if (shipMode !== 'none') {
                refreshVessels();
            }
            timers.push(setInterval(refreshVessels, STATIONS_POLL_MS));
        }
        tsListener = store.on('timestamp', (ts: number) => onTimestamp(ts));
        onTimestamp(Number(store.get('timestamp')));
    });

    onDestroy(() => {
        detachChartCursor();
        timers.forEach(clearInterval);
        timers = [];
        if (tsListener !== null) {
            store.off(tsListener);
        }
        document.removeEventListener('click', onDocClick, true);
        vLayer?.destroy();
        vLayer = null;
        layer?.destroy();
        layer = null;
    });
</script>

<style lang="less">
    .cpt {
        font-size: 13px;
        h3 {
            margin: 14px 0 6px;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            opacity: 0.7;
        }
    }
    .cpt--mobile {
        padding: 6px 8px;
    }
    .cpt-modes {
        display: flex;
        gap: 6px;
        margin: 8px 0;
        button {
            flex: 1;
            padding: 7px 4px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(255, 255, 255, 0.06);
            color: inherit;
            font-weight: 600;
            cursor: pointer;
            &.active {
                background: #fff;
                color: #111;
                border-color: #fff;
            }
        }
    }
    .cpt-modes--small button {
        padding: 5px 4px;
        font-size: 12px;
    }
    .cpt-search {
        width: 100%;
        box-sizing: border-box;
        margin: 6px 0;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        background: rgba(0, 0, 0, 0.25);
        color: inherit;
        font: inherit;
    }
    .cpt-link-btn {
        background: none;
        border: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
        padding: 0;
        text-align: left;
        small {
            opacity: 0.6;
            margin-left: 4px;
        }
    }
    .cpt-list--fleet {
        margin-top: 6px;
    }
    :global(.cpt-ship) {
        position: relative;
        width: 22px;
        height: 22px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }
    :global(.cpt-ship svg) {
        filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9));
    }
    :global(.cpt-ship span) {
        position: absolute;
        left: 20px;
        top: 2px;
        padding: 0 4px;
        border-radius: 6px;
        background: rgba(10, 14, 20, 0.85);
        color: #ffd54a;
        font: 700 11px/15px system-ui, sans-serif;
        white-space: nowrap;
    }
    :global(.cpt-ship--stale) {
        opacity: 0.45;
    }
    .cpt-status {
        margin: 4px 0 8px;
        line-height: 1.4;
    }
    .cpt-rep {
        color: #ffc93c;
        font-weight: 600;
    }
    .cpt-link {
        margin-left: 8px;
        background: none;
        border: none;
        color: #6cb6ff;
        text-decoration: underline;
        cursor: pointer;
        padding: 0;
        font: inherit;
    }
    .cpt-muted {
        opacity: 0.6;
    }
    .cpt-err {
        color: #ff8a80;
    }
    .cpt-legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        font-size: 11px;
        opacity: 0.9;
        i {
            display: inline-block;
            width: 10px;
            height: 10px;
            border-radius: 2px;
            margin-right: 4px;
            vertical-align: -1px;
            &.round {
                border-radius: 50%;
            }
        }
        .cpt-legend__w {
            font-style: italic;
            font-weight: 700;
        }
    }
    .cpt-legend + .cpt-legend {
        margin-top: 4px;
    }
    .cpt-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .cpt-row {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 5px 6px;
        border: none;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.04);
        color: inherit;
        cursor: pointer;
        text-align: left;
        font: inherit;
        &:hover,
        &.sel {
            background: rgba(255, 255, 255, 0.14);
        }
    }
    .cpt-row__val {
        font-weight: 700;
        white-space: nowrap;
    }
    .cpt-sources {
        list-style: none;
        margin: 0;
        padding: 0;
        li {
            display: flex;
            justify-content: space-between;
            padding: 2px 0;
        }
        a {
            color: #6cb6ff;
        }
    }
    .cpt-help {
        margin-top: 14px;
        font-size: 11px;
        line-height: 1.45;
        opacity: 0.7;
    }

    /* Marqueurs sur la carte */
    :global(.cpt-icon) {
        background: none;
        border: none;
    }
    :global(.cpt-m) {
        position: relative;
        width: 44px;
        height: 44px;
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
    }
    :global(.cpt-m svg) {
        overflow: visible;
        filter: drop-shadow(0 0 1.5px rgba(0, 0, 0, 0.9));
    }
    :global(.cpt-m svg path),
    :global(.cpt-m svg circle) {
        fill: var(--c);
        stroke: #111;
        stroke-width: 1.2;
    }
    :global(.cpt-m span) {
        position: absolute;
        top: 29px;
        padding: 0 4px;
        border-radius: 7px;
        background: rgba(10, 14, 20, 0.85);
        color: #fff;
        font: 700 11px/15px system-ui, sans-serif;
        white-space: nowrap;
        border: 1px solid var(--c);
    }
    :global(.cpt-m span small) {
        font-size: 9px;
        margin-left: 1px;
        opacity: 0.8;
    }
    :global(.cpt-m--prio span) {
        border-color: #ffd54a;
        box-shadow: 0 0 0 1px #ffd54a;
    }
    :global(.cpt-m--off svg path) {
        stroke: #fff;
    }
    :global(.cpt-m--stale) {
        opacity: 0.45;
    }
    :global(.cpt-w) {
        position: relative;
        width: 44px;
        height: 44px;
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
    }
    :global(.cpt-w svg) {
        overflow: visible;
        filter: drop-shadow(0 0 1.5px rgba(0, 0, 0, 0.9));
    }
    :global(.cpt-w svg .ring) {
        fill: rgba(8, 30, 66, 0.8);
        stroke: var(--c);
        stroke-width: 2.2;
    }
    :global(.cpt-w svg path) {
        fill: none;
        stroke: var(--c);
        stroke-width: 2.4;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    :global(.cpt-w svg .dot) {
        fill: var(--c);
    }
    :global(.cpt-w--off svg .ring) {
        stroke-dasharray: 4 2;
    }
    :global(.cpt-w span) {
        position: absolute;
        top: 29px;
        padding: 0 5px;
        border-radius: 3px;
        background: #0b2a55;
        color: #fff;
        font: italic 700 11px/15px system-ui, sans-serif;
        white-space: nowrap;
        border: 1px solid var(--c);
    }
    :global(.cpt-w span small) {
        font-size: 9px;
        margin-left: 1px;
        opacity: 0.8;
    }

    /* Fiche du capteur */
    :global(.cpt-popup .leaflet-popup-content) {
        margin: 10px 12px;
    }
    :global(.cpt-pop) {
        font: 12px/1.4 system-ui, sans-serif;
        color: #222;
        min-width: 250px;
    }
    :global(.cpt-pop__head) {
        font-size: 14px;
        display: flex;
        align-items: center;
        gap: 6px;
    }
    :global(.cpt-badge) {
        font-size: 10px;
        background: #ffd54a;
        color: #222;
        border-radius: 4px;
        padding: 0 4px;
        font-weight: 700;
    }
    :global(.cpt-pop__sub) {
        color: #666;
        margin: 1px 0 6px;
    }
    :global(.cpt-pop__stale) {
        color: #c62828;
        font-weight: 700;
    }
    :global(.cpt-pop__rep) {
        color: #b26a00;
        font-weight: 700;
    }
    :global(.cpt-pop__big) {
        display: flex;
        justify-content: space-between;
        text-align: center;
        margin: 4px 0;
    }
    :global(.cpt-pop__big div) {
        flex: 1;
    }
    :global(.cpt-pop__big b) {
        font-size: 22px;
        text-shadow: 0 0 1px rgba(0, 0, 0, 0.6);
    }
    :global(.cpt-pop__big small) {
        margin-left: 2px;
        color: #555;
    }
    :global(.cpt-pop__big span) {
        display: block;
        color: #777;
        font-size: 10px;
    }
    :global(.cpt-pop__trend) {
        margin: 6px 0;
        padding: 4px 6px;
        background: #f3f6fa;
        border-radius: 5px;
    }
    :global(.cpt-pop__models) {
        width: 100%;
        border-collapse: collapse;
        margin-top: 6px;
    }
    :global(.cpt-pop__models th) {
        text-align: left;
        font-weight: 600;
        color: #777;
        font-size: 10px;
    }
    :global(.cpt-pop__models td) {
        padding: 1px 2px;
    }
    :global(.cpt-pop__models td.warn) {
        color: #c62828;
        font-weight: 700;
    }
    :global(.cpt-pop__hint) {
        color: #888;
        font-size: 10px;
        margin: 2px 0 6px;
    }
    :global(.cpt-pop__msg) {
        color: #777;
        margin: 6px 0;
    }
    :global(.cpt-pop__links) {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        margin-top: 6px;
    }
    :global(.cpt-pop__links a) {
        color: #1769c1;
        font-weight: 600;
    }
    :global(.cpt-popup--compact .leaflet-popup-content) {
        margin: 8px 10px;
    }
    :global(.cpt-popup--compact .cpt-pop) {
        min-width: 0;
        font-size: 11px;
    }
    :global(.cpt-popup--compact .cpt-pop__big b) {
        font-size: 20px;
    }
    :global(.cpt-popup--compact .cpt-pop__hint) {
        display: none;
    }
    :global(.cpt-popup--compact .cpt-chart__legend) {
        font-size: 9px;
    }
    :global(.cpt-chartbox) {
        margin-top: 8px;
    }
    :global(.cpt-chart) {
        display: block;
        width: 100%;
        height: auto;
        background: #fafbfc;
        border-radius: 4px;
        touch-action: none;
        user-select: none;
    }
    :global(.cpt-chart .g) {
        stroke: #e3e7ec;
        stroke-width: 1;
    }
    :global(.cpt-chart .g0) {
        stroke: #c9d0d8;
    }
    :global(.cpt-chart .fut) {
        fill: #eef3f9;
    }
    :global(.cpt-chart .lx) {
        font: 10px system-ui, sans-serif;
        fill: #666;
        text-anchor: middle;
    }
    :global(.cpt-chart .ly) {
        font: 10px system-ui, sans-serif;
        fill: #666;
        text-anchor: end;
    }
    :global(.cpt-chart .ly.u) {
        font-weight: 700;
    }
    :global(.cpt-chart .lc) {
        font: 9px system-ui, sans-serif;
        fill: #aaa;
        text-anchor: end;
    }
    :global(.cpt-chart .lt) {
        font: 700 10px system-ui, sans-serif;
        fill: #555;
    }
    :global(.cpt-chart .lf) {
        font: italic 9px system-ui, sans-serif;
        fill: #7a8aa0;
    }
    :global(.cpt-chart .a) {
        fill: none;
        stroke: #1f6fd1;
        stroke-width: 2.2;
        stroke-linejoin: round;
    }
    :global(.cpt-chart .b) {
        fill: none;
        stroke: #e8403a;
        stroke-width: 1.3;
    }
    :global(.cpt-chart .gz) {
        fill: rgba(232, 64, 58, 0.12);
    }
    :global(.cpt-chart .ma) {
        fill: none;
        stroke: #f08c00;
        stroke-width: 1.6;
        stroke-dasharray: 5 3;
    }
    :global(.cpt-chart .me) {
        fill: none;
        stroke: #7b3fbf;
        stroke-width: 1.6;
        stroke-dasharray: 1.5 2.5;
        stroke-linecap: round;
    }
    :global(.cpt-chart .dir) {
        fill: #1f6fd1;
    }
    :global(.cpt-chart .now) {
        stroke: #7a8aa0;
        stroke-width: 1;
        stroke-dasharray: 2 2;
    }
    :global(.cpt-chart .rep) {
        stroke: #ffb300;
        stroke-width: 2;
    }
    :global(.cpt-chart .hz) {
        fill: transparent;
        cursor: crosshair;
    }
    :global(.cpt-chart .hv) {
        pointer-events: none;
    }
    :global(.cpt-chart .hl) {
        stroke: #222;
        stroke-width: 1;
    }
    :global(.cpt-chart .hb) {
        fill: rgba(20, 24, 30, 0.88);
    }
    :global(.cpt-chart .ht) {
        font: 10px system-ui, sans-serif;
        fill: #fff;
    }
    :global(.cpt-chart .ht .h0) {
        font-weight: 700;
    }
    :global(.cpt-chart__hint) {
        font-size: 10px;
        color: #999;
        margin-top: 2px;
    }
    :global(.cpt-chart__legend) {
        font-size: 10px;
        color: #777;
        margin-top: 2px;
    }
    :global(.cpt-chart__legend i) {
        display: inline-block;
        width: 12px;
        height: 3px;
        margin: 0 3px 2px 6px;
        vertical-align: middle;
    }
    :global(.cpt-chart__legend i.a) {
        background: #1f6fd1;
    }
    :global(.cpt-chart__legend i.b) {
        background: #e8403a;
    }
    :global(.cpt-chart__legend i.dir) {
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: #1f6fd1;
    }
    :global(.cpt-chart__legend i.ma) {
        background: repeating-linear-gradient(90deg, #f08c00 0 5px, transparent 5px 8px);
    }
    :global(.cpt-chart__legend i.me) {
        background: repeating-linear-gradient(90deg, #7b3fbf 0 2px, transparent 2px 4px);
    }
</style>
