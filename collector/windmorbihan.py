"""
Capteurs Windmorbihan (ENVSN, Compagnie des Ports du Morbihan, Centrale Nantes).

Accès autorisé par Windmorbihan (accord donné à Stan, confirmé par écrit), en attendant leur flux JSON officiel.
Conditions convenues : se comporter comme un visiteur, sans charger leur réseau.
  - une seule requête par lecture : celle que leur carte fait déjà (dernières mesures de tous les capteurs) ;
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

URL = 'https://obs.windmorbihan.com/mesures/getlastalljson'
SITE = 'https://obs.windmorbihan.com'
UA = ('windy-plugin-capteurs/1.0 (lecteur autorisé par Windmorbihan ; '
      'https://github.com/Stan-svg12/windy-plugin-capteurs)')
DAY_EVERY_S = 10 * 60
NIGHT_EVERY_S = 30 * 60
DAY_HOURS = range(7, 22)  # 7 h - 22 h, heure de Paris
MAX_AGE_S = 6 * 3600  # capteur muet depuis plus de 6 h : non affiché

# Identifiant Windmorbihan -> nom, position (approchée pour certains : à affiner), page du capteur
STATIONS = {
    '73091264': ('Phare des Cardinaux', 47.3215, -2.8348, '/les-cardinaux'),
    '73091265': ('Isthme (Penthièvre)', 47.5370, -3.1310, '/isthme'),
    '73091277': ("Sémaphore d'Étel", 47.6455, -3.2140, '/node/73091277'),
    '73091304': ('Phare du Four', 47.2981, -2.6339, '/phare-du-four'),
    '73091305': ('Phare du Grand Charpentier', 47.21361, -2.318889, '/node/73091305'),
    '73091306': ('Jetée Est, Saint-Nazaire', 47.2680, -2.1950, '/node/73091306'),
    '73091279': ('Phare de la Teignouse', 47.4572, -3.0461, '/la-teignouse'),
    '10380037': ('Phare de Port Navalo', 47.5483, -2.9186, '/phare-de-port-navalo'),
    '73091300': ('Pen Men (Groix)', 47.6481, -3.5094, '/pen-men'),
    '73091293': ("Île d'Arz", 47.5900, -2.8000, '/ile-d-arz'),
    '73091286': ('Feu de Kerroch', 47.7038, -3.4601, '/feu-de-kerroch'),
    '10438252': ('ENVSN (Saint-Pierre-Quiberon)', 47.5095, -3.1194, '/ecole-nationale-de-voile'),
}

_STATE = {}


def bind_state(state):
    """Le collecteur passe son état persistant (horaire de la dernière lecture, dernières mesures)."""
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


def parse(records, now):
    out = []
    for r in records if isinstance(records, list) else []:
        nid = str(r.get('nid', ''))
        meta = STATIONS.get(nid)
        if not meta:
            continue
        created = r.get('created') or {}
        try:
            t = float(next(iter(created))) if isinstance(created, dict) and created else _num(created)
        except (StopIteration, TypeError, ValueError):
            t = None
        ws, wg, wd = _num(r.get('wind_pow_knot')), _num(r.get('wind_pow_knot_max')), _num(r.get('wind_dir_true'))
        if t is None or ws is None or now - t > MAX_AGE_S:
            continue
        if ws == 0 and (wg or 0) == 0 and (wd or 0) == 0:
            continue  # capteur en panne (zéros)
        name, lat, lon, path = meta
        out.append({
            'id': f'wm:{nid}', 'name': name, 'lat': lat, 'lon': lon, 'url': SITE + path,
            'obs': [{'t': t, 'ws': ws, 'wg': wg, 'wd': wd, 'hs': None, 'tp': None, 'mwd': None}],
        })
    return out


def fetch(cfg, log):
    if os.environ.get('WINDMORBIHAN', 'on').lower() in ('off', '0', 'false', 'non'):
        log('windmorbihan : coupé (WINDMORBIHAN=off)')
        return []
    now = time.time()
    if not _due(now):
        # Pas de nouvelle lecture : on renvoie les dernières mesures connues (fusionnées sans doublon)
        return parse(_STATE.get('last_records', []), now)
    req = urllib.request.Request(URL, headers={'user-agent': UA, 'accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            records = json.loads(resp.read().decode('utf-8'))
    except Exception as e:
        log(f'windmorbihan : lecture impossible ({e})')
        return parse(_STATE.get('last_records', []), now)
    _STATE['last_fetch'] = now
    _STATE['last_records'] = records
    got = parse(records, now)
    unknown = [str(r.get('nid')) for r in records if str(r.get('nid')) not in STATIONS] if isinstance(records, list) else []
    if unknown:
        log(f'windmorbihan : capteurs inconnus à ajouter dans STATIONS : {", ".join(unknown)}')
    log(f'windmorbihan : lecture à {datetime.fromtimestamp(now, timezone.utc):%H:%M}Z, {len(got)} capteurs actifs')
    return got
