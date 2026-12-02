//about page, opened from the header's "?" button

const fs = require('fs')
const path = require('path')
const { ipcRenderer } = require('electron')
const packageJson = require('../../../../../package.json')

const iconPath = path.join(__dirname, '../../../../../assets/icon.png') //good lord
const iconDataUrl = `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`

function platformLabel(about) {
    const platform = about.platforms[process.platform] || process.platform;
    return `${platform} · ${about.architectures[process.arch] || process.arch}`;
}

module.exports = {
    id: 'about',

    icon: iconDataUrl,
    title: 'VacuumTube',
    crumb: (locale) => locale.about.title,
    description: (locale) => locale.about.description,
    badge: (locale) => locale.about.version.replace('{version}', packageJson.version),

    sections: (config, locale) => {
        const about = locale.about;

        return [
            {
                rows: [
                    { type: 'info', title: about.platform_label, value: platformLabel(about) }
                ]
            },
            {
                rows: [
                    { type: 'button', title: about.view_github, run: () => ipcRenderer.invoke('open-project-page') },
                    { type: 'button', title: about.latest_releases, run: () => ipcRenderer.invoke('open-release-page') }
                ]
            }
        ];
    }
}
