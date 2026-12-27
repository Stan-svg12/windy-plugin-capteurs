import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
    name: 'windy-plugin-capteurs',
    version: '1.0.0',
    icon: '🌬️',
    title: 'Capteurs vent et vagues en direct',
    description:
        'Vent, rafales et vagues mesurés en temps réel de la Manche à la Gascogne : Windmorbihan, Météo-France, OpenWindMap et bouées du large, comparés aux modèles.',
    author: 'Stan-svg12',
    repository: 'https://github.com/__CAPTEURS_REPO__',
    desktopUI: 'rhpane',
    mobileUI: 'small',
    desktopWidth: 340,
    routerPath: '/capteurs/:station?',
    private: true,
};

export default config;
