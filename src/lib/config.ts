/**
 * Dépôt GitHub qui héberge les mesures (branche « data », réécrite toutes les 5 min par le workflow collect).
 * La valeur est injectée par le workflow de publication (owner/repo).
 */
const REPO = '__CAPTEURS_REPO__';

export const HAS_REPO = /^[\w.-]+\/[\w.-]+$/.test(REPO);
const RAW = HAS_REPO ? `https://raw.githubusercontent.com/${REPO}/data` : '';
export const STATIONS_URL = HAS_REPO ? `${RAW}/stations.json` : '';
export const HISTORY_URL = HAS_REPO ? `${RAW}/history.json` : '';
export const VESSELS_URL = HAS_REPO ? `${RAW}/vessels.json` : '';

export const STATIONS_POLL_MS = 3 * 60 * 1000;
export const HISTORY_MAX_AGE_MS = 10 * 60 * 1000;
/** Au delà de cet écart avec l'heure actuelle, la frise Windy passe les capteurs en mode « rejeu » */
export const REPLAY_THRESHOLD_MS = 20 * 60 * 1000;

export const STORAGE_PREFIX = 'windy-plugin-capteurs:';
