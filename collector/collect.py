#!/usr/bin/env python3
"""
Collecteur des capteurs de vent et de vagues de la côte atlantique et de la Manche.

Sources (chacune est facultative, une source en panne n'arrête pas les autres) :
  - windmorbihan : capteurs Windmorbihan, prioritaires sur leur zone (module windmorbihan.py)
  - meteofrance  : stations Météo-France côtières, pas de 6 min (secret METEOFRANCE_API_KEY)
  - owm          : balises OpenWindMap (Pioupiou / Windbird), open data
  - ndbc         : bouées et bateaux-feux du large (NOAA NDBC)
  - candhis      : houlographes CANDHIS du Cerema (secret CANDHIS_API_KEY)

Sorties (répertoire --out) :
  stations.json : dernière mesure, tendance et comparaison aux modèles de chaque capteur (lu au démarrage du plugin)
  history.json  : 24 h de mesures au pas de 20 min (lu à la demande : courbes, rejeu de la frise)
  state.json    : état interne (mesures brutes 24 h, cache des modèles), relu au passage suivant
"""
from __future__ import annotations

import argparse
import json
import math
import os

import sys
import time
import traceback
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

KN_PER_MS = 1.943844
KN_PER_KMH = 1 / 1.852
UA = 'windy-plugin-capteurs (relais GitHub Actions, usage non commercial)'

SOURCES = {
    'windmorbihan': {'name': 'Windmorbihan', 'url': 'https://www.windmorbihan.com', 'licence': 'Données Windmorbihan (capteurs, houlographes CEREMA, stations Météo-France relayées), utilisées avec leur accord'},
    'meteofrance': {'name': 'Météo-France', 'url': 'https://meteo.data.gouv.fr', 'licence': 'Licence Ouverte Etalab'},
    'owm': {'name': 'OpenWindMap', 'url': 'https://www.openwindmap.org', 'licence': 'Données OpenWindMap / Pioupiou, licence OpenWindMap'},
    'ndbc': {'name': 'NOAA NDBC', 'url': 'https://www.ndbc.noaa.gov', 'licence': 'Domaine public (NOAA)'},
    'candhis': {'name': 'CANDHIS / Cerema', 'url': 'https://candhis.cerema.fr', 'licence': 'Licence Ouverte Etalab'},
    'openmeteo': {'name': 'Open-Meteo (modèles)', 'url': 'https://open-meteo.com', 'licence': 'CC BY 4.0'},
    'ais': {'name': 'AIS (aisstream.io)', 'url': 'https://aisstream.io', 'licence': 'Positions AIS, récepteurs côtiers'},
}


# ----------------------------------------------------------------------------- utilitaires


def http_get(url, headers=None, timeout=40):
    h = {'user-agent': UA, 'accept': '*/*'}
    h.update(headers or {})
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def get_json(url, headers=None, timeout=40):
    return json.loads(http_get(url, headers, timeout).decode('utf-8'))


def num(x):
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def parse_time(s):
    """ISO 8601 -> epoch s."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return float(s) / (1000 if s > 1e11 else 1)
    s = str(s).strip().replace('Z', '+00:00')
    from datetime import datetime, timezone
    try:
        d = datetime.fromisoformat(s)
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.timestamp()


def dist_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(min(1, a)))


def in_bbox(cfg, lat, lon):
    b = cfg['bbox']
    return lat is not None and lon is not None and b['lat_min'] <= lat <= b['lat_max'] and b['lon_min'] <= lon <= b['lon_max']


_coast_cache = {}


def near_sea(lat, lon, km):
    """Vrai si de la mer se trouve à moins de km : on garde les stations du littoral, pas celles de l'intérieur."""
    key = (round(lat, 3), round(lon, 3), km)
    if key in _coast_cache:
        return _coast_cache[key]
    from global_land_mask import globe
    import numpy as np

    if not globe.is_land(lat, lon):
        _coast_cache[key] = True
        return True
    rings = []
    for r in (km / 3, 2 * km / 3, km):
        for b in range(0, 360, 20):
            dlat = r * math.cos(math.radians(b)) / 111.2
            dlon = r * math.sin(math.radians(b)) / (111.2 * math.cos(math.radians(lat)))
            rings.append((lat + dlat, lon + dlon))
    la = np.array([p[0] for p in rings])
    lo = np.array([p[1] for p in rings])
    res = bool((~globe.is_land(la, lo)).any())
    _coast_cache[key] = res
    return res


def circ_mean(degs):
    degs = [d for d in degs if d is not None]
    if not degs:
        return None
    s = sum(math.sin(math.radians(d)) for d in degs)
    c = sum(math.cos(math.radians(d)) for d in degs)
    if abs(s) < 1e-9 and abs(c) < 1e-9:
        return None
    return (math.degrees(math.atan2(s, c)) + 360) % 360


def ang_diff(a, b):
    """a - b signé dans [-180, 180] (positif = rotation horaire, le vent tourne à droite)."""
    return ((a - b + 540) % 360) - 180


def obs(t, ws=None, wg=None, wd=None, hs=None, tp=None, mwd=None):
    """Mesure normalisée : vitesses en nœuds, directions d'où vient le vent / la houle, vagues en m et s."""
    return {'t': t, 'ws': ws, 'wg': wg, 'wd': wd, 'hs': hs, 'tp': tp, 'mwd': mwd}


# ----------------------------------------------------------------------------- sources


def src_owm(cfg, log):
    """OpenWindMap : toutes les balises en direct (Pioupiou et Windbird)."""
    d = get_json('https://api.pioupiou.fr/v1/live/all')
    out = []
    for s in d.get('data', []):
        loc = s.get('location') or {}
        m = s.get('measurements') or {}
        lat, lon = num(loc.get('latitude')), num(loc.get('longitude'))
        if not in_bbox(cfg, lat, lon) or not near_sea(lat, lon, cfg['coast_km']):
            continue
        if (s.get('status') or {}).get('state') not in (None, 'on'):
            continue
        t = parse_time(m.get('date'))
        ws, wg, wd = num(m.get('wind_speed_avg')), num(m.get('wind_speed_max')), num(m.get('wind_heading'))
        if t is None or ws is None:
            continue
        sid = s.get('id')
        out.append({
            'id': f'owm:{sid}', 'src': 'owm', 'name': ((s.get('meta') or {}).get('name') or f'Balise {sid}').strip(),
            'lat': lat, 'lon': lon, 'url': 'https://www.openwindmap.org',
            'obs': [obs(t, ws * KN_PER_KMH, wg * KN_PER_KMH if wg is not None else None, wd)],
        })
    log(f'owm : {len(out)} balises sur la côte')
    return out


def _ndbc_meta():
    meta = {}
    try:
        root = ET.fromstring(http_get('https://www.ndbc.noaa.gov/activestations.xml'))
        for st in root.iter('station'):
            meta[st.get('id', '').upper()] = (num(st.get('lat')), num(st.get('lon')), st.get('name'))
    except Exception as e:  # la position par défaut reste possible via les fichiers
        print(f'::warning::NDBC activestations indisponible : {e}')
    return meta


def parse_ndbc_txt(text, since):
    lines = [l for l in text.splitlines() if l.strip()]
    if not lines or not lines[0].startswith('#'):
        return []
    head = lines[0].lstrip('#').split()
    col = {h: i for i, h in enumerate(head)}
    out = []
    for l in lines[2:]:
        p = l.split()
        if len(p) < len(head):
            continue
        g = lambda k: (None if k not in col or p[col[k]] in ('MM', '999', '99.0', '9999') else num(p[col[k]]))  # noqa: E731
        from datetime import datetime, timezone
        try:
            yy = int(p[col['YY']])
            t = datetime(yy if yy > 100 else 2000 + yy, int(p[col['MM']]), int(p[col['DD']]), int(p[col['hh']]),
                         int(p[col.get('mm', col['hh'])]) if 'mm' in col else 0, tzinfo=timezone.utc).timestamp()
        except (KeyError, ValueError):
            continue
        if t < since:
            break  # fichier du plus récent au plus ancien
        ws, wg, hs = g('WSPD'), g('GST'), g('WVHT')
        wd, tp, mwd = g('WDIR'), g('DPD'), g('MWD')
        if ws is None and hs is None:
            continue
        out.append(obs(t, ws * KN_PER_MS if ws is not None else None, wg * KN_PER_MS if wg is not None else None,
                       wd, hs, tp, mwd))
    out.reverse()
    return out


def src_ndbc(cfg, log):
    meta = _ndbc_meta()
    since = time.time() - cfg['history_hours'] * 3600
    out = []

    def one(sid):
        try:
            text = http_get(f'https://www.ndbc.noaa.gov/data/realtime2/{sid}.txt').decode('utf-8', 'replace')
        except Exception as e:
            log(f'ndbc {sid} : {e}')
            return None
        lat, lon, name = meta.get(sid.upper(), (None, None, None))
        o = parse_ndbc_txt(text, since)
        if not o or lat is None:
            return None
        return {'id': f'ndbc:{sid}', 'src': 'ndbc', 'name': (name or f'Bouée {sid}').strip(), 'lat': lat, 'lon': lon,
                'url': f'https://www.ndbc.noaa.gov/station_page.php?station={sid}', 'offshore': True, 'obs': o}

    with ThreadPoolExecutor(4) as ex:
        for r in ex.map(one, cfg['ndbc']['stations']):
            if r and in_bbox(cfg, r['lat'], r['lon']):
                out.append(r)
    log(f'ndbc : {len(out)} bouées')
    return out


MF_BASE = 'https://public-api.meteofrance.fr/public'


def _mf_headers(key):
    return {'apikey': key, 'accept': 'application/json'}


def src_meteofrance(cfg, log, state):
    key = os.environ.get('METEOFRANCE_API_KEY', '').strip()
    if not key:
        log('meteofrance : clé absente (secret METEOFRANCE_API_KEY), source ignorée')
        return []
    # Liste des stations (nom, position), mise en cache une fois par jour
    st = state.setdefault('mf_stations', {})
    if not st.get('list') or time.time() - st.get('at', 0) > 86400:
        try:
            raw = http_get(f'{MF_BASE}/DPObs/v1/liste-stations', {'apikey': key}).decode('utf-8-sig', 'replace')
            rows = [r.split(';') for r in raw.splitlines() if r.strip()]
            head = [h.strip().lower() for h in rows[0]]
            idx = lambda *names: next((head.index(n) for n in names if n in head), None)  # noqa: E731
            i_id, i_nom = idx('id_station', 'id'), idx('nom_usuel', 'nom')
            i_lat, i_lon = idx('latitude', 'lat'), idx('longitude', 'lon')
            lst = {}
            for r in rows[1:]:
                try:
                    lst[r[i_id].strip()] = (r[i_nom].strip(), float(r[i_lat].replace(',', '.')), float(r[i_lon].replace(',', '.')))
                except (TypeError, ValueError, IndexError):
                    continue
            st['list'], st['at'] = lst, time.time()
        except Exception as e:
            log(f'meteofrance : liste des stations indisponible ({e})')
            st.setdefault('list', {})
    names = st.get('list', {})
    out = {}

    def one(dep):
        url = f'{MF_BASE}/DPPaquetObs/v1/paquet/infrahoraire-6m?id-departement={dep}&format=json'
        try:
            return get_json(url, _mf_headers(key))
        except Exception as e:
            log(f'meteofrance {dep} : {e}')
            return []

    with ThreadPoolExecutor(4) as ex:
        for rows in ex.map(one, cfg['meteofrance']['departments']):
            for r in rows if isinstance(rows, list) else []:
                sid = str(r.get('geo_id_insee') or r.get('id_station') or '').strip()
                lat, lon = num(r.get('lat')), num(r.get('lon'))
                nm = names.get(sid)
                if nm:
                    lat = lat if lat is not None else nm[1]
                    lon = lon if lon is not None else nm[2]
                if not sid or not in_bbox(cfg, lat, lon) or not near_sea(lat, lon, cfg['coast_km']):
                    continue
                t = parse_time(r.get('validity_time') or r.get('reference_time'))
                ff, dd, fx = num(r.get('ff')), num(r.get('dd')), num(r.get('fxi10') or r.get('fxi'))
                if t is None or ff is None:
                    continue
                s = out.setdefault(sid, {
                    'id': f'mf:{sid}', 'src': 'meteofrance', 'name': (nm[0] if nm else r.get('nom_usuel') or sid).title(),
                    'lat': lat, 'lon': lon, 'url': 'https://meteofrance.com', 'obs': []})
                s['obs'].append(obs(t, ff * KN_PER_MS, fx * KN_PER_MS if fx is not None else None, dd))
    log(f'meteofrance : {len(out)} stations côtières')
    return list(out.values())


def src_windmorbihan(cfg, log, state):
    try:
        import windmorbihan
    except ImportError:
        log('windmorbihan : module pas encore branché')
        return []
    windmorbihan.bind_state(state)
    out = windmorbihan.fetch(cfg, log)
    for s in out:
        s.setdefault('src', 'windmorbihan')
        s.setdefault('prio', s['src'] == 'windmorbihan')
    log(f'windmorbihan : {len(out)} capteurs')
    return out


def src_candhis(cfg, log):
    key = os.environ.get('CANDHIS_API_KEY', '').strip()
    if not key:
        log('candhis : clé absente (secret CANDHIS_API_KEY), source ignorée')
        return []
    try:
        import candhis
    except ImportError:
        log('candhis : module pas encore branché')
        return []
    out = candhis.fetch(cfg, log, key)
    log(f'candhis : {len(out)} houlographes')
    return out


# ----------------------------------------------------------------------------- traitement


def merge_history(state, fresh, cfg, now):
    """Ajoute les nouvelles mesures à l'historique brut (24 h, sans doublon de date)."""
    hist = state.setdefault('obs', {})
    meta = state.setdefault('meta', {})
    keep_from = now - cfg['history_hours'] * 3600 - 1800
    for s in fresh:
        sid = s['id']
        meta[sid] = {k: v for k, v in s.items() if k != 'obs'}
        meta[sid]['seen'] = now
        rows = {round(o['t']): o for o in hist.get(sid, [])}
        for o in s['obs']:
            if o['t'] <= now + 600:
                rows[round(o['t'])] = o
        hist[sid] = [rows[k] for k in sorted(rows) if k >= keep_from]
    # capteurs disparus depuis plus de 24 h
    for sid in [k for k, m in meta.items() if now - m.get('seen', 0) > cfg['history_hours'] * 3600]:
        meta.pop(sid, None)
        hist.pop(sid, None)


def mean_window(rows, t0, t1, key):
    v = [r[key] for r in rows if t0 <= r['t'] <= t1 and r.get(key) is not None]
    return sum(v) / len(v) if v else None


def trend(rows, now):
    """Évolution sur une heure : vent qui forcit/mollit (nœuds) et rotation (degrés, + = vers la droite)."""
    if not rows:
        return None
    last = rows[-1]['t']
    if now - last > 3600:
        return None
    cur_ws = mean_window(rows, last - 1200, last, 'ws')
    old_ws = mean_window(rows, last - 4500, last - 2700, 'ws')
    cur_wd = circ_mean([r['wd'] for r in rows if last - 1200 <= r['t'] <= last])
    old_wd = circ_mean([r['wd'] for r in rows if last - 4500 <= r['t'] <= last - 2700])
    out = {}
    if cur_ws is not None and old_ws is not None:
        out['dws'] = round(cur_ws - old_ws, 1)
    if cur_wd is not None and old_wd is not None and (cur_ws or 0) >= 3:
        out['dwd'] = round(ang_diff(cur_wd, old_wd))
    return out or None


def fetch_models(cfg, stations, log):
    """Séries horaires des modèles (24 h passées + 48 h) à la position de chaque capteur, par paquets."""
    models = cfg['models']['list']
    out = {}
    pts = [(s['id'], round(s['lat'], 4), round(s['lon'], 4)) for s in stations]
    for i in range(0, len(pts), 50):
        chunk = pts[i:i + 50]
        q = {
            'latitude': ','.join(str(p[1]) for p in chunk),
            'longitude': ','.join(str(p[2]) for p in chunk),
            'hourly': 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
            'models': ','.join(models.values()),
            'wind_speed_unit': 'kn',
            'past_days': 1,
            'forecast_days': 2,
            'timeformat': 'unixtime',
            'cell_selection': 'sea',
        }
        try:
            d = get_json('https://api.open-meteo.com/v1/forecast?' + urllib.parse.urlencode(q), timeout=60)
        except Exception as e:
            log(f'open-meteo : {e}')
            continue
        if isinstance(d, dict):
            d = [d]
        for (sid, _, _), loc in zip(chunk, d):
            h = loc.get('hourly') or {}
            series = {'t': h.get('time') or []}
            for short, full in models.items():
                series[short] = {
                    'ws': h.get(f'wind_speed_10m_{full}'),
                    'wd': h.get(f'wind_direction_10m_{full}'),
                    'wg': h.get(f'wind_gusts_10m_{full}'),
                }
            out[sid] = series
        time.sleep(1)
    log(f'open-meteo : modèles pour {len(out)} capteurs')
    return out


def interp_series(ts, vals, t):
    if not ts or not vals:
        return None
    for i in range(1, len(ts)):
        if ts[i] >= t:
            a, b = vals[i - 1], vals[i]
            if a is None or b is None:
                return a if b is None else b
            f = (t - ts[i - 1]) / (ts[i] - ts[i - 1])
            return a + (b - a) * f
    return None


def model_compare(series, rows, now, models):
    """Valeur actuelle de chaque modèle et biais moyen mesuré - modèle sur 24 h (pas horaire)."""
    if not series:
        return None
    out = {}
    ts = series.get('t') or []
    for short in models:
        m = series.get(short) or {}
        ws_now = interp_series(ts, m.get('ws'), now)
        if ws_now is None:
            continue
        wd_now = None
        wds = m.get('wd') or []
        if wds and ts:
            j = min(range(len(ts)), key=lambda k: abs(ts[k] - now))
            wd_now = wds[j]
        diffs = []
        for k, th in enumerate(ts):
            if th > now or th < now - 86400 or (m.get('ws') or [None] * len(ts))[k] is None:
                continue
            o = mean_window(rows, th - 1200, th + 1200, 'ws')
            if o is not None:
                diffs.append(o - m['ws'][k])
        out[short] = {
            'ws': round(ws_now, 1),
            'wd': None if wd_now is None else round(wd_now),
            'wg': None if interp_series(ts, m.get('wg'), now) is None else round(interp_series(ts, m.get('wg'), now), 1),
            'bias': round(sum(diffs) / len(diffs), 1) if len(diffs) >= 6 else None,
            'n': len(diffs),
        }
    return out or None


def nearest_cam(cfg, lat, lon):
    best = None
    for c in cfg['webcams'].get('list', []):
        d = dist_km(lat, lon, c['lat'], c['lon'])
        if d <= cfg['webcams'].get('max_km', 5) and (best is None or d < best[0]):
            best = (d, c)
    return None if best is None else {'name': best[1]['name'], 'url': best[1]['url']}


def r1(x, nd=1):
    return None if x is None else round(x, nd)


def build_outputs(state, cfg, now, statuses):
    meta, hist = state.get('meta', {}), state.get('obs', {})
    models = state.get('models', {}).get('series', {})
    stale = cfg['stale_min']
    stations = []
    for sid, m in meta.items():
        rows = hist.get(sid, [])
        if not rows:
            continue
        last = rows[-1]
        # Dernière valeur connue de chaque grandeur (les vagues et le vent n'arrivent pas toujours ensemble)
        latest = {}
        for k in ('ws', 'wg', 'wd', 'hs', 'tp', 'mwd'):
            for r in reversed(rows):
                if r.get(k) is not None and last['t'] - r['t'] <= 3 * 3600:
                    latest[k] = r[k]
                    break
        rec = {
            'id': sid, 'src': m['src'], 'name': m['name'], 'lat': round(m['lat'], 5), 'lon': round(m['lon'], 5),
            'url': m.get('url'), 't': round(last['t']),
            'ws': r1(latest.get('ws')), 'wg': r1(latest.get('wg')), 'wd': None if latest.get('wd') is None else round(latest['wd']),
            'hs': r1(latest.get('hs'), 2), 'tp': r1(latest.get('tp')), 'mwd': None if latest.get('mwd') is None else round(latest['mwd']),
            'stale_min': stale.get(m['src'], stale['default']),
        }
        if m.get('prio'):
            rec['prio'] = True
        if m.get('offshore'):
            rec['offshore'] = True
        tr = trend(rows, now)
        if tr:
            rec['trend'] = tr
        mc = model_compare(models.get(sid), rows, now, cfg['models']['list'])
        if mc:
            rec['models'] = mc
        cam = m.get('cam') or nearest_cam(cfg, m['lat'], m['lon'])
        if cam:
            rec['cam'] = cam
        stations.append(rec)
    # Priorité Windmorbihan : les autres capteurs trop proches d'un capteur prioritaire sont marqués doublons
    prio = [s for s in stations if s.get('prio')]
    for s in stations:
        if s.get('prio'):
            continue
        for p in prio:
            if dist_km(s['lat'], s['lon'], p['lat'], p['lon']) <= cfg['dedup_km']:
                s['dup'] = p['id']
                break
    stations.sort(key=lambda s: (not s.get('prio'), s['src'], s['name']))

    # Historique compact : pas de 20 min, une ligne [indice, ws×10, wg×10, wd, hs×100, mwd] par pas renseigné
    step = cfg['history_step_min'] * 60
    t0 = (int(now) // step) * step - cfg['history_hours'] * 3600
    hcomp = {}
    for sid in meta:
        bins = {}
        for r in hist.get(sid, []):
            k = int((r['t'] - t0) // step)
            if k >= 0:
                bins[k] = r  # dernière mesure du pas
        rows = []
        for k in sorted(bins):
            r = bins[k]
            q = lambda v, f: None if v is None else int(round(v * f))  # noqa: E731
            rows.append([k, q(r.get('ws'), 10), q(r.get('wg'), 10), q(r.get('wd'), 1), q(r.get('hs'), 100), q(r.get('mwd'), 1)])
        if rows:
            hcomp[sid] = rows
    stations_doc = {
        'v': 1, 'updated': round(now), 'sources': SOURCES, 'status': statuses,
        'models': {'names': {'arome': 'AROME HD', 'ecmwf': 'ECMWF'}, 'at': round(state.get('models', {}).get('at', 0))},
        'stations': stations,
    }
    # Modèles à la position des capteurs : pas horaire, de 25 h avant à 7 h après maintenant, [ws×10, wg×10, wd]
    mcomp = {}
    h0 = (int(now) // 3600) * 3600 - 25 * 3600
    h1 = h0 + 32 * 3600
    q = lambda v, f: None if v is None else int(round(v * f))  # noqa: E731
    for sid in hcomp:
        ser = models.get(sid)
        if not ser or not ser.get('t'):
            continue
        ts = ser['t']
        idx = [i for i, t in enumerate(ts) if h0 <= t <= h1]
        if not idx:
            continue
        rec = {'t0': ts[idx[0]], 'step': 3600}
        for short in cfg['models']['list']:
            m = ser.get(short) or {}
            cols = [m.get('ws') or [], m.get('wg') or [], m.get('wd') or []]
            at = lambda c, i: c[i] if i < len(c) else None  # noqa: E731
            rows = [[q(at(cols[0], i), 10), q(at(cols[1], i), 10), q(at(cols[2], i), 1)] for i in idx]
            if any(r[0] is not None for r in rows):
                rec[short] = rows
        if len(rec) > 2:
            mcomp[sid] = rec
    history_doc = {'v': 2, 't0': t0, 'step': step, 'fields': ['k', 'ws10', 'wg10', 'wd', 'hs100', 'mwd'], 'stations': hcomp,
                   'models': mcomp}
    return stations_doc, history_doc


# ----------------------------------------------------------------------------- programme


def run(out_dir, state_path, offline_sources=None):
    with open(os.path.join(HERE, 'config.json'), encoding='utf-8') as f:
        cfg = json.load(f)
    state = {}
    if state_path and os.path.exists(state_path):
        try:
            with open(state_path, encoding='utf-8') as f:
                state = json.load(f)
        except Exception:
            state = {}
    now = time.time()
    statuses = {}
    logs = []

    def logger(name):
        def log(msg):
            print(msg, flush=True)
            logs.append(msg)
        return log

    fetchers = offline_sources or {
        'windmorbihan': lambda: src_windmorbihan(cfg, logger('windmorbihan'), state),
        'meteofrance': lambda: src_meteofrance(cfg, logger('meteofrance'), state),
        'owm': lambda: src_owm(cfg, logger('owm')),
        'ndbc': lambda: src_ndbc(cfg, logger('ndbc')),
        'candhis': lambda: src_candhis(cfg, logger('candhis')),
    }
    fresh = []
    for name, fn in fetchers.items():
        try:
            got = fn()
            fresh += got
            statuses[name] = {'ok': True, 'n': len(got)}
        except Exception as e:
            traceback.print_exc()
            statuses[name] = {'ok': False, 'n': 0, 'error': str(e)[:200]}
            print(f'::warning::{name} en échec : {e}', flush=True)
    merge_history(state, fresh, cfg, now)

    # Modèles : rafraîchis toutes les 3 h, ou quand de nouveaux capteurs apparaissent
    mstate = state.setdefault('models', {})
    known = set(mstate.get('series', {}))
    current = set(state['meta'])
    if offline_sources is None and (now - mstate.get('at', 0) > cfg['models']['refresh_min'] * 60 or current - known):
        stations = [state['meta'][k] for k in current]
        try:
            series = fetch_models(cfg, stations, logger('openmeteo'))
            if series:
                mstate['series'] = {k: v for k, v in {**mstate.get('series', {}), **series}.items() if k in current}
                mstate['at'] = now
            statuses['openmeteo'] = {'ok': bool(series), 'n': len(series)}
        except Exception as e:
            statuses['openmeteo'] = {'ok': False, 'n': 0, 'error': str(e)[:200]}

    # Navires (AIS) : facultatif, ne bloque jamais les capteurs
    vessels_doc = None
    if offline_sources is None:
        try:
            import ais
            vessels_doc = ais.collect(cfg, logger('ais'), state, os.path.dirname(HERE))
            if vessels_doc is not None:
                statuses['ais'] = {'ok': True, 'n': len(vessels_doc['vessels'])}
        except Exception as e:
            traceback.print_exc()
            statuses['ais'] = {'ok': False, 'n': 0, 'error': str(e)[:200]}

    stations_doc, history_doc = build_outputs(state, cfg, now, statuses)
    os.makedirs(out_dir, exist_ok=True)
    docs = [('stations.json', stations_doc), ('history.json', history_doc)]
    if vessels_doc is not None:
        docs.append(('vessels.json', vessels_doc))
    for name, doc in docs:
        with open(os.path.join(out_dir, name), 'w', encoding='utf-8') as f:
            json.dump(doc, f, separators=(',', ':'), ensure_ascii=False)
    with open(state_path or os.path.join(out_dir, 'state.json'), 'w', encoding='utf-8') as f:
        json.dump(state, f, separators=(',', ':'))
    n = len(stations_doc['stations'])
    print(f'{n} capteurs publiés · ' + ' · '.join(f"{k} {v['n']}{'' if v['ok'] else ' (échec)'}" for k, v in statuses.items()), flush=True)
    return stations_doc, history_doc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='pub')
    ap.add_argument('--state', default=None, help='état du passage précédent (par défaut <out>/state.json)')
    a = ap.parse_args()
    run(a.out, a.state or os.path.join(a.out, 'state.json'))


if __name__ == '__main__':
    main()
