const configManager = require('../../../config')

const FALLBACK_PRESETS = [ 5, 10, 15, 20, 30, 45, 60 ]
const MIN_MINUTES = 1
const MAX_MINUTES = 600

function presets(config) {
    let value = config.time_limit_presets
    if (!Array.isArray(value)) return FALLBACK_PRESETS.slice()

    return value
        .map((item) => Math.round(Number(item)))
        .filter((item) => Number.isFinite(item) && item >= MIN_MINUTES && item <= MAX_MINUTES)
}

//any value from 1 to 600, not just the ones that used to be listed
function minutes(value) {
    let parsed = Math.round(Number(value))
    if (!Number.isFinite(parsed)) return null

    return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, parsed))
}

function label(locale, count) {
    return locale.time_limit.minutes.replace('{count}', count)
}

module.exports = {
    id: 'time_limit',

    title: (locale) => locale.time_limit.title,
    description: (locale) => locale.time_limit.description,

    sections: (config, locale) => {
        let text = locale.time_limit
        let current = Number(config.time_limit_minutes)
        let list = presets(config)
        let layout = config.time_limit_layout === 'side' ? 'side' : 'center'

        let setPresets = (values) => configManager.set({
            time_limit_presets: [ ...new Set(values) ].sort((a, b) => a - b)
        })

        let layoutButton = (value, title) => ({
            type: 'button',
            id: `time-limit-layout-${value}`,
            title: `${layout === value ? '✓ ' : ''}${title}`,
            run: () => configManager.set({ time_limit_layout: value })
        })

        return [
            {
                title: text.default_section,
                rows: [
                    { type: 'info', title: text.current, value: label(locale, current) },
                    {
                        type: 'input',
                        id: 'time-limit-default',
                        title: text.set_default,
                        description: text.any_value,
                        numeric: true,
                        maxLength: 3,
                        value: String(current),
                        onCommit: (raw) => {
                            let value = minutes(raw)
                            if (value !== null) configManager.set({ time_limit_minutes: value })
                        }
                    },
                    { type: 'notice', title: text.how_title, text: text.how_description },
                    { type: 'notice', tone: 'warning', text: text.relaunch }
                ]
            },
            {
                title: text.behaviour,
                rows: [
                    { type: 'toggle', key: 'time_limit_show_in_progress' },
                    { type: 'toggle', key: 'time_limit_limit_rewind' },
                    { type: 'toggle', key: 'time_limit_allow_pausing' }
                ]
            },
            {
                title: text.prompt_times,
                rows: [
                    ...(list.length
                        ? list.map((value) => ({
                            type: 'button',
                            id: `time-limit-preset-${value}`,
                            title: label(locale, value),
                            description: text.remove_hint,
                            run: () => setPresets(list.filter((item) => item !== value))
                        }))
                        : [ { type: 'text', text: text.no_times } ]),
                    {
                        type: 'input',
                        id: 'time-limit-add',
                        title: text.add_time,
                        description: text.any_value,
                        numeric: true,
                        maxLength: 3,
                        value: '',
                        onCommit: (raw) => {
                            let value = minutes(raw)
                            if (value !== null) setPresets([ ...list, value ])
                        }
                    }
                ]
            },
            {
                title: text.appearance,
                rows: [
                    { type: 'info', title: text.layout, value: layout === 'side' ? text.layout_side : text.layout_center },
                    layoutButton('center', text.layout_center),
                    layoutButton('side', text.layout_side),
                    { type: 'notice', text: text.layout_hint }
                ]
            }
        ]
    }
}
