"""
Positions AIS des navires (aisstream.io, flux gratuit, récepteurs côtiers).

À chaque passage du collecteur, on écoute le flux pendant LISTEN_S secondes :
  - sur toute la zone du plugin (tous les navires) ;
  - dans le monde entier pour les MMSI de la flotte (flotte.json), tant qu'ils sont à portée d'un récepteur.
L'état (dernière position, nom, type, traces de la flotte) est conservé entre deux passages.
"""
from __future__ import annotations

import asyncio
import json
import os
import time
from datetime import datetime

STREAM = 'wss://stream.aisstream.io/v0/stream'
LISTEN_S = int(os.environ.get('AIS_LISTEN_S', '75'))
KEEP_ALL_S = 45 * 60  # un navire non entendu depuis 45 min disparaît de « Tous »
KEEP_FLEET_S = 48 * 3600  # la flotte garde sa dernière position 48 h
TRACK_S = 12 * 3600  # trace de la flotte sur 12 h
TRACK_STEP_S = 120

MSG_TYPES = ['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport', 'ShipStaticData',
             'StaticDataReport']


def category(t):
    """Code de type AIS -> catégorie affichée."""
    if t is None:
        return 'unknown'
    t = int(t)
    if t == 36:
        return 'sailing'
    if t == 37:
        return 'pleasure'
    if t == 30:
        return 'fishing'
    if 60 <= t <= 69:
        return 'passenger'
    if 70 <= t <= 79:
        return 'cargo'
    if 80 <= t <= 89:
        return 'tanker'
    if 40 <= t <= 49:
        return 'highspeed'
    if t in (31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 58, 59, 35):
        return 'special'
    return 'other'


def parse_time(s):
    if not s:
        return time.time()
    s = str(s).replace(' +0000 UTC', '+00:00').replace(' UTC', '+00:00')
    try:
        # « 2026-12-27 11:42:03.123456789 +0000 UTC » : on tronque les nanosecondes
        head, _, tz = s.partition('+')
        if '.' in head:
            a, b = head.split('.', 1)
            head = f'{a}.{b[:6]}'
        return datetime.fromisoformat(head.strip() + '+' + (tz or '00:00')).timestamp()
    except ValueError:
        return time.time()


def load_fleet(root):
    path = os.path.join(root, 'flotte.json')
    if not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as f:
        d = json.load(f)
    fleet = {}
    for group, boats in (d.get('groupes') or {}).items():
        for b in boats:
            mmsi = str(b.get('mmsi', '')).strip()
            if mmsi.isdigit() and len(mmsi) == 9:
                fleet[mmsi] = {'name': b.get('nom') or b.get('name') or '', 'group': group}
    return fleet


def apply(state, msg, fleet):
    meta = msg.get('MetaData') or {}
    mmsi = str(meta.get('MMSI') or '').strip()
    if not mmsi:
        return
    mt = msg.get('MessageType')
    body = (msg.get('Message') or {}).get(mt) or {}
    v = state.setdefault(mmsi, {})
    v['seen'] = time.time()
    name = (meta.get('ShipName') or '').strip()
    if name:
        v['name'] = name
    if mt in ('PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport'):
        lat, lon = meta.get('latitude'), meta.get('longitude')
        if lat is None or lon is None or abs(lat) > 90 or abs(lon) > 180 or (lat == 0 and lon == 0):
            return
        t = parse_time(meta.get('time_utc'))
        if t < v.get('t', 0):
            return
        v.update({'lat': round(lat, 5), 'lon': round(lon, 5), 't': t})
        sog, cog, hdg = body.get('Sog'), body.get('Cog'), body.get('TrueHeading')
        v['sog'] = None if sog is None or sog >= 102.3 else round(sog, 1)
        v['cog'] = None if cog is None or cog >= 360 else round(cog)
        v['hdg'] = None if hdg is None or hdg >= 360 else int(hdg)
        if mt == 'ExtendedClassBPositionReport' and body.get('Type') is not None:
            v['type'] = body.get('Type')
        if mmsi in fleet:
            tr = v.setdefault('track', [])
            if not tr or t - tr[-1][0] >= TRACK_STEP_S:
                tr.append([round(t), v['lat'], v['lon']])
    elif mt == 'ShipStaticData':
        if body.get('Type') is not None:
            v['type'] = body.get('Type')
        if body.get('Name'):
            v['name'] = body['Name'].strip()
        if body.get('Destination'):
            v['dest'] = body['Destination'].strip()
        dim = body.get('Dimension') or {}
        if dim.get('A') is not None and dim.get('B') is not None:
            v['len'] = int(dim['A']) + int(dim['B'])
    elif mt == 'StaticDataReport':
        ra, rb = body.get('ReportA') or {}, body.get('ReportB') or {}
        if ra.get('Valid') and ra.get('Name'):
            v['name'] = ra['Name'].strip()
        if rb.get('Valid') and rb.get('ShipType') is not None:
            v['type'] = rb['ShipType']
        dim = rb.get('Dimension') or {}
        if rb.get('Valid') and dim.get('A') is not None and dim.get('B') is not None:
            v['len'] = int(dim['A']) + int(dim['B'])


async def _listen(key, boxes, mmsi_filter, seconds, sink, log, label):
    import websockets

    sub = {'APIKey': key, 'BoundingBoxes': boxes, 'FilterMessageTypes': MSG_TYPES}
    if mmsi_filter:
        sub['FiltersShipMMSI'] = mmsi_filter[:50]
    n = 0
    end = time.time() + seconds
    try:
        async with websockets.connect(STREAM, open_timeout=20, ping_interval=20, max_size=2 ** 22) as ws:
            await ws.send(json.dumps(sub))
            while True:
                left = end - time.time()
                if left <= 0:
                    break
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=left)
                except asyncio.TimeoutError:
                    break
                try:
                    msg = json.loads(raw)
                except (ValueError, TypeError):
                    continue
                if 'error' in msg:
                    log(f'ais {label} : {msg["error"]}')
                    break
                sink(msg)
                n += 1
    except Exception as e:  # coupure réseau, clé refusée…
        log(f'ais {label} : {type(e).__name__}: {e}')
    return n


def collect(cfg, log, state, root):
    key = os.environ.get('AISSTREAM_API_KEY', '').strip()
    if not key:
        log('ais : clé absente (secret AISSTREAM_API_KEY), source ignorée')
        return None
    fleet = load_fleet(root)
    vessels = state.setdefault('ais', {})
    b = cfg['bbox']
    zone = [[[b['lat_min'], b['lon_min']], [b['lat_max'], b['lon_max']]]]

    def sink(msg):
        apply(vessels, msg, fleet)

    async def both():
        tasks = [_listen(key, zone, None, LISTEN_S, sink, log, 'zone')]
        if fleet:
            tasks.append(_listen(key, [[[-90, -180], [90, 180]]], list(fleet), LISTEN_S, sink, log, 'flotte'))
        return await asyncio.gather(*tasks)

    counts = asyncio.run(both())
    now = time.time()
    for mmsi in list(vessels):
        v = vessels[mmsi]
        keep = KEEP_FLEET_S if mmsi in fleet else KEEP_ALL_S
        # sans position récente, on garde 6 h le nom et le type (ils arrivent souvent avant la position)
        if now - v.get('t', 0) > keep and now - v.get('seen', 0) > 6 * 3600:
            vessels.pop(mmsi, None)
            continue
        if 'track' in v:
            v['track'] = [p for p in v['track'] if now - p[0] <= TRACK_S]
    log(f'ais : {sum(counts)} messages, {sum(1 for v in vessels.values() if "t" in v and now - v["t"] <= KEEP_ALL_S)} navires actifs')
    return build(vessels, fleet, now)


def build(vessels, fleet, now):
    """vessels.json : une ligne compacte par navire actif, et le détail de la flotte (avec trace)."""
    rows = []
    fl = {}
    for mmsi, v in vessels.items():
        if 't' not in v:
            continue
        age = now - v['t']
        in_fleet = mmsi in fleet
        if age > (KEEP_FLEET_S if in_fleet else KEEP_ALL_S):
            continue
        cat = category(v.get('type'))
        name = v.get('name') or (fleet.get(mmsi, {}).get('name') if in_fleet else '') or ''
        rows.append([int(mmsi), v['lat'], v['lon'], v.get('sog'), v.get('cog'), v.get('hdg'), cat, round(v['t']), name])
        if in_fleet:
            fl[mmsi] = {
                'name': fleet[mmsi]['name'] or name, 'group': fleet[mmsi]['group'], 'dest': v.get('dest'),
                'len': v.get('len'), 'type': cat, 'track': v.get('track', []),
            }
    for mmsi, f in fleet.items():
        if mmsi not in fl:
            fl[mmsi] = {'name': f['name'], 'group': f['group'], 'missing': True}
    details = {mmsi: {k: v[k] for k in ('dest', 'len') if v.get(k) is not None}
               for mmsi, v in vessels.items() if 't' in v and now - v['t'] <= KEEP_ALL_S and (v.get('dest') or v.get('len'))}
    return {
        'v': 1, 'updated': round(now),
        'fields': ['mmsi', 'lat', 'lon', 'sog', 'cog', 'hdg', 'cat', 't', 'name'],
        'vessels': rows, 'fleet': fl, 'details': details,
    }
