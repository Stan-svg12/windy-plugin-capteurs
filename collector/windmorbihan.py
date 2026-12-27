"""
Capteurs Windmorbihan : réseau complet affiché sur www.windmorbihan.com
(capteurs Windmorbihan / ENVSN / ports, stations Météo-France 6 min qu'ils relaient, houlographes CEREMA).

Accès autorisé par Windmorbihan (accord donné à Stan, confirmé par écrit), en attendant leur flux JSON officiel.
Conditions convenues : se comporter comme un visiteur, sans charger leur réseau.
  - par lecture, uniquement les deux fichiers que leur carte charge déjà à chaque visite :
    dernières mesures de vent (getlastalljson.json) et dernières mesures de houle (latest-waves.json) ;
  - la liste des capteurs (positions) n'est relue qu'une fois par jour ;
  - une lecture toutes les 10 min en journée, toutes les 30 min la nuit (heure de Paris) ;
  - le lecteur s'identifie clairement (User-Agent), pour qu'ils puissent le reconnaître, le limiter ou le couper.
Interrupteur : variable WINDMORBIHAN=off dans le workflow (ou supprimer ce fichier) pour arrêter immédiatement.
"""
from __future__ import annotations

import json
import os
import time
import urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

LAST_URL = 'https://private2.windmorbihan.com/mesures/getlastalljson.json'
WAVES_URL = 'https://private2.windmorbihan.com/mesures/latest-waves.json'
LIST_URL = 'https://backend.windmorbihan.com/capteurs/list.json'
SITE = 'https://www.windmorbihan.com/'
UA = ('windy-plugin-capteurs/1.1 (lecteur autorisé par Windmorbihan ; '
      'https://github.com/Stan-svg12/windy-plugin-capteurs)')
DAY_EVERY_S = 10 * 60
NIGHT_EVERY_S = 30 * 60
LIST_EVERY_S = 24 * 3600
DAY_HOURS = range(7, 22)  # 7 h - 22 h, heure de Paris
MAX_AGE_S = 6 * 3600  # capteur muet depuis plus de 6 h : non affiché

# Secours si la liste officielle est illisible : relevé de leur liste du 27/12/2026.
# nid -> (nom, lat, lon, catégorie)  ; catégorie 'mf' = station Météo-France relayée
WIND_FALLBACK = {
    '1': ('École de voile Océane', 47.567, -3.004, 'internal'),
    '2': ('Sémaphore de Saint-Gildas', 47.1337, -2.24585, 'internal'),
    '3': ('Noirmoutier', 47.02458, -2.3067, 'internal'),
    '4': ('Île Dumet', 47.411505, -2.620043, 'internal'),
    '5': ('Phare de la Teignouse', 47.457333, -3.0458, 'internal'),
    '6': ('Drénec', 47.71791, -4.0088, 'internal'),
    '7': ('Pointe de Trévignon', 47.79325, -3.85535, 'internal'),
    '8': ('Pornichet', 47.258259, -2.35234, 'internal'),
    '9': ("Île d'Arz", 47.595, -2.81044, 'internal'),
    '10': ('Phare de Port Navalo', 47.5478, -2.9183, 'internal'),
    '11': ('Feu de Kerroch', 47.699518, -3.46097, 'internal'),
    '12': ('Cap de la Chèvre', 48.16999, -4.552714, 'internal'),
    '13': ('Loctudy', 47.833689, -4.156273, 'internal'),
    '14': ('I2N (Saint-Pierre-Quiberon)', 47.5095, -3.1194, 'internal'),
    '73091264': ('Phare des Cardinaux', 47.3212, -2.8349, 'internal'),
    '73091265': ('Isthme (Penthièvre)', 47.5508, -3.1347, 'internal'),
    '73091277': ("Sémaphore d'Étel", 47.6461, -3.2144, 'internal'),
    '73091300': ('Pen Men (Groix)', 47.6477, -3.5097, 'internal'),
    '73091304': ('Phare du Four', 47.2978, -2.6343, 'internal'),
    '73091305': ('Phare du Grand Charpentier', 47.2225, -2.3158, 'internal'),
    '73091306': ('Port de Saint-Nazaire, jetée Est', 47.2688, -2.2008, 'internal'),
    '7205': ('Lann Bihoué', 47.762833, -3.435667, 'mf'),
    '29058003': ('Beg Meil', 47.8545, -3.976167, 'mf'),
    '29158001': ('Penmarch', 47.7975, -4.374833, 'mf'),
    '29168001': ('Pointe du Raz', 48.0388, -4.732, 'mf'),
    '29214001': ('Plovan', 47.9158, -4.3775, 'mf'),
    '44103001': ('Saint-Nazaire Montoir', 47.3138, -2.1545, 'mf'),
    '44184001': ('Sémaphore de Chemoulin', 47.2337, -2.2985, 'mf'),
    '56009001': ('Belle-Île', 47.2943, -3.2183, 'mf'),
    '56069001': ('Groix sémaphore', 47.6523, -3.5023, 'mf'),
    '56186003': ('Quiberon aérodrome', 47.4798, -3.099, 'mf'),
}
WAVE_FALLBACK = {
    '2911': ('Pierres Noires (houlographe)', 48.290333, -4.968333, 'cerema'),
    '4403': ('Plateau du Four (houlographe)', 47.239833, -2.7805, 'cerema'),
    '5602': ('Belle-Île (houlographe)', 47.329405, -3.285, 'cerema'),
    '8504': ("Île d'Yeu Nord (houlographe)", 46.85706, -2.295, 'cerema'),
    '8505': ('Noirmoutier (houlographe)', 46.923833, -2.467917, 'cerema'),
}

_STATE = {}


def bind_state(state):
    """Le collecteur passe son état persistant (horaires des lectures, dernières mesures, liste des capteurs)."""
    global _STATE
    _STATE = state.setdefault('windmorbihan', {})


def _due(now):
    h = datetime.fromtimestamp(now, ZoneInfo('Europe/Paris')).hour
    every = DAY_EVERY_S if h in DAY_HOURS else NIGHT_EVERY_S
    return now - _STATE.get('last_fetch', 0) >= every - 30


def _num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _get(url):
    req = urllib.request.Request(url, headers={'user-agent': UA, 'accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode('utf-8'))


def _time(r):
    c = r.get('created')
    if isinstance(c, dict) and c:
        return _num(next(iter(c)))
    return _num(c)


def parse_list(doc):
    """list.json -> ({nid: (nom, lat, lon, cat)} vent, idem houle)."""
    sensors = (doc or {}).get('sensors') or {}

    def conv(group):
        out = {}
        for nid, s in (sensors.get(group) or {}).items():
            lat, lon = _num(s.get('lat')), _num(s.get('lng'))
            if lat is None or lon is None:
                continue
            out[str(nid)] = ((s.get('label') or str(nid)).strip(), lat, lon, s.get('category') or '')
        return out

    return conv('WindSensor'), conv('WaveSensor')


def _station(nid, meta, kind):
    name, lat, lon, cat = meta
    mf = cat == 'mf'
    return {
        'id': f'mf:{nid}' if mf else f'wm:{kind}{nid}',
        'src': 'meteofrance' if mf else 'windmorbihan',
        'prio': not mf,
        'via': 'windmorbihan',
        'name': name, 'lat': lat, 'lon': lon, 'url': SITE,
        'obs': [],
    }


def parse(last, waves, wind_meta, wave_meta, now):
    out = []
    for r in last if isinstance(last, list) else []:
        nid = str(r.get('nid', ''))
        meta = wind_meta.get(nid)
        t = _time(r)
        ws, wg, wd = _num(r.get('wind_pow_knot')), _num(r.get('wind_pow_knot_max')), _num(r.get('wind_dir_true'))
        if not meta or t is None or ws is None or now - t > MAX_AGE_S:
            continue
        if ws == 0 and (wg or 0) == 0 and (wd or 0) == 0:
            continue  # capteur en panne (zéros)
        s = _station(nid, meta, '')
        s['obs'].append({'t': t, 'ws': ws, 'wg': wg, 'wd': wd, 'hs': None, 'tp': None, 'mwd': None})
        out.append(s)
    for r in waves if isinstance(waves, list) else []:
        nid = str(r.get('nid', ''))
        meta = wave_meta.get(nid)
        t, hs = _time(r), _num(r.get('wah'))
        if not meta or t is None or hs is None or now - t > MAX_AGE_S:
            continue
        s = _station(nid, meta, 'h')
        s['obs'].append({'t': t, 'ws': None, 'wg': None, 'wd': None,
                         'hs': hs, 'tp': _num(r.get('wap')), 'mwd': _num(r.get('wad'))})
        out.append(s)
    return out


def _meta(now, log):
    """Liste des capteurs : relue une fois par jour, sinon cache, sinon secours intégré."""
    if now - _STATE.get('list_fetch', 0) >= LIST_EVERY_S:
        try:
            wind, wave = parse_list(_get(LIST_URL))
            if wind:
                _STATE['list'] = {'wind': wind, 'wave': wave}
                _STATE['list_fetch'] = now
                log(f'windmorbihan : liste relue ({len(wind)} capteurs vent, {len(wave)} houlographes)')
        except Exception as e:
            log(f'windmorbihan : liste illisible ({e}), positions de secours')
            _STATE['list_fetch'] = now - LIST_EVERY_S + 3600  # nouvel essai dans 1 h
    cached = _STATE.get('list') or {}
    wind = {k: tuple(v) for k, v in (cached.get('wind') or WIND_FALLBACK).items()}
    wave = {k: tuple(v) for k, v in (cached.get('wave') or WAVE_FALLBACK).items()}
    return wind, wave


def fetch(cfg, log):
    if os.environ.get('WINDMORBIHAN', 'on').lower() in ('off', '0', 'false', 'non'):
        log('windmorbihan : coupé (WINDMORBIHAN=off)')
        return []
    now = time.time()
    wind_meta, wave_meta = _meta(now, log)
    if not _due(now):
        # Pas de nouvelle lecture : dernières mesures connues (fusionnées sans doublon par le collecteur)
        return parse(_STATE.get('last_records', []), _STATE.get('last_waves', []), wind_meta, wave_meta, now)
    try:
        last = _get(LAST_URL)
        _STATE['last_records'] = last
    except Exception as e:
        log(f'windmorbihan : vent illisible ({e})')
    try:
        _STATE['last_waves'] = _get(WAVES_URL)
    except Exception as e:
        log(f'windmorbihan : houle illisible ({e})')
    _STATE['last_fetch'] = now
    got = parse(_STATE.get('last_records', []), _STATE.get('last_waves', []), wind_meta, wave_meta, now)
    n_wm = sum(1 for s in got if s['src'] == 'windmorbihan')
    log(f'windmorbihan : lecture à {datetime.fromtimestamp(now, timezone.utc):%H:%M}Z, '
        f'{len(got)} capteurs actifs ({n_wm} Windmorbihan/houlographes, {len(got) - n_wm} Météo-France relayés)')
    return got
