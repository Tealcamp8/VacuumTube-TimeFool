//a small TV style dialog for the time limit: the opening prompt, the custom minutes stepper, the end
//of video prompt and the time up notice. lives in a shadow root so no page or extension css reaches it.
;(function (exports) {
'use strict'

const STYLE = `
:host {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    display: block;
    font-family: 'YouTube Sans', Roboto, Arial, sans-serif;
    font-size: 16px;
    font-weight: 400;
    line-height: normal;
    letter-spacing: normal;
    color: #fff;
    text-align: left;
    cursor: default;
    user-select: none;
}

:host(.tf-hidden) {
    display: none;
}

* {
    box-sizing: border-box;
}

.tf-backdrop {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.82);
}

.tf-panel {
    width: min(560px, 88vw);
    max-height: 86vh;
    overflow: auto;
    padding: 26px 30px 30px;
    border-radius: 18px;
    background: #212121;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}

/*side bar layout: docked to the right edge so the video stays visible*/
:host(.tf-side) .tf-backdrop {
    align-items: stretch;
    justify-content: flex-end;
    background: rgba(0, 0, 0, 0.45);
}

:host(.tf-side) .tf-panel {
    width: min(420px, 92vw);
    height: 100%;
    max-height: none;
    padding: 40px 26px 32px;
    border-radius: 18px 0 0 18px;
}

.tf-title {
    font-size: 26px;
    font-weight: 700;
    line-height: 1.2;
}

.tf-message {
    margin-top: 8px;
    font-size: 16px;
    line-height: 1.4;
    color: #aaa;
}

.tf-options {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 22px;
}

.tf-option {
    padding: 14px 16px;
    border-radius: 10px;
    background: #2b2b2b;
    font-size: 16px;
    font-weight: 500;
    transition: background 0.12s ease, color 0.12s ease;
}

.tf-option:hover {
    background: #333;
}

.tf-option.tf-focused,
.tf-option.tf-focused:hover {
    background: #fff;
    color: #212121;
    box-shadow: 0 0 0 2px #fff;
}
`

const PAD_KEYS = {
    0: 'Enter',
    12: 'ArrowUp',
    13: 'ArrowDown',
    14: 'ArrowLeft',
    15: 'ArrowRight',
    1: 'Escape'
}

const BADGE_STYLE = `
:host {
    position: fixed;
    right: 28px;
    bottom: 28px;
    z-index: 2147483646;
    display: block;
    pointer-events: none;
    font-family: 'YouTube Sans', Roboto, Arial, sans-serif;
    font-size: 18px;
    font-weight: 600;
    line-height: normal;
    letter-spacing: normal;
    color: #fff;
    text-align: left;
    user-select: none;
}

.tf-badge {
    padding: 10px 18px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.78);
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
    transition: opacity 160ms ease;
    opacity: 1;
}

.tf-badge.tf-hidden {
    opacity: 0;
}
`

//the locked part of the progress bar is painted with css, the same way sponsorblock tints its
//segments. leanback rerenders the bar and would drop any element added to it, so the shade has to be
//a style rather than an element. sponsorblock owns ::after on the slider, so the shade uses ::before
const REWIND_BASE = `
ytlr-progress-bar [idomkey="slider"]::before,
ytlr-multi-markers-player-bar-renderer [idomkey^="chapter-"]::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 3;
    background: none;
}
`

const REWIND_STYLE_ID = 'timefool-rewind-shade'

function createRewindShade() {
    let style = null

    //videos with chapters paint the bar as a row of chapter segments, so the shade cannot be one
    //gradient across the whole bar: each chapter gets the part of itself that is left of the shade
    function chapterShade(percent) {
        let chapters = [...document.querySelectorAll('ytlr-multi-markers-player-bar-renderer [idomkey^="chapter-"]')]
        if (!chapters.length) return ''

        let spans = chapters.map((chapter) => {
            let rect = chapter.getBoundingClientRect()
            return { key: chapter.getAttribute('idomkey'), start: rect.left, end: rect.right }
        })

        let start = Math.min(...spans.map((span) => span.start))
        let end = Math.max(...spans.map((span) => span.end))
        let width = end - start

        if (!(width > 0)) return ''

        let floor = start + width * Math.max(0, Math.min(1, percent / 100))

        return spans.map((span) => {
            let spanWidth = span.end - span.start
            let share = spanWidth > 0 ? Math.max(0, Math.min(1, (Math.min(span.end, floor) - span.start) / spanWidth)) * 100 : 0
            share = Math.round(share * 100) / 100

            return `
ytlr-multi-markers-player-bar-renderer [idomkey="${span.key}"]::before {
    background: linear-gradient(to right, rgba(0, 0, 0, 0.75) 0%, rgba(0, 0, 0, 0.75) ${share}%, transparent ${share}%, transparent 100%);
}`
        }).join('')
    }

    function ensure() {
        if (style) return

        style = document.createElement('style')
        style.id = REWIND_STYLE_ID
        ;(document.head || document.documentElement).appendChild(style)
        style.textContent = REWIND_BASE
    }

    return {
        //fraction of the bar, from the start, that rewinding can no longer reach
        show(fraction) {
            ensure()

            let percent = Math.round(Math.max(0, Math.min(1, Number(fraction) || 0)) * 10000) / 100

            style.textContent = REWIND_BASE + `
ytlr-progress-bar [idomkey="slider"]::before {
    background: linear-gradient(to right, rgba(0, 0, 0, 0.75) 0%, rgba(0, 0, 0, 0.75) ${percent}%, transparent ${percent}%, transparent 100%);
}
` + chapterShade(percent)
        },
        hide() {
            if (style) style.textContent = REWIND_BASE
        },
        destroy() {
            if (style) style.remove()
            style = null
        }
    }
}

//a small pill in the corner with the time left, shown on interaction and faded out again
function createTimerBadge(options = {}) {
    let host = document.createElement('div')
    host.className = 'tf-timer-badge'

    let shadow = host.attachShadow({ mode: 'open' })
    let style = document.createElement('style')
    style.textContent = BADGE_STYLE

    let pill = document.createElement('div')
    pill.className = 'tf-badge tf-hidden'

    shadow.append(style, pill)

    let container = options.container ? options.container() : null
    ;(container || document.body).appendChild(host)

    return {
        show(text) {
            pill.textContent = text
            pill.classList.remove('tf-hidden')
        },
        hide() {
            pill.classList.add('tf-hidden')
        },
        destroy() {
            host.remove()
        }
    }
}

function createElement(tag, className, text) {
    let element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text

    return element
}

function createDialog(options = {}) {
    let host = null
    let shadow = null
    let titleElement = null
    let messageElement = null
    let listElement = null
    let current = null
    let rendered = []
    let index = 0
    let keydownListener = null
    let keyupListener = null
    let padTimer = null
    let padHeld = new Set()

    function ensureMounted() {
        if (host) return

        host = createElement('div')
        host.id = 'timefool-dialog'
        shadow = host.attachShadow({ mode: 'open' })

        let style = document.createElement('style')
        style.textContent = STYLE

        titleElement = createElement('div', 'tf-title')
        messageElement = createElement('div', 'tf-message')
        listElement = createElement('div', 'tf-options')

        let panel = createElement('div', 'tf-panel')
        panel.append(titleElement, messageElement, listElement)

        let backdrop = createElement('div', 'tf-backdrop')
        backdrop.appendChild(panel)
        backdrop.addEventListener('click', (event) => {
            if (event.target === backdrop) cancel()
        })

        shadow.append(style, backdrop)

        let container = (options.container && options.container()) || document.body || document.documentElement
        container.appendChild(host)
        host.classList.add('tf-hidden')
    }

    function model() {
        return current ? current.model : null
    }

    //read each time a prompt opens, so changing the setting applies to the next prompt
    function layout() {
        let value = typeof options.layout === 'function' ? options.layout() : options.layout

        return value === 'side' ? 'side' : 'center'
    }

    function render() {
        let value = model()
        if (!value) return

        titleElement.textContent = value.title || ''

        let message = typeof value.message === 'function' ? value.message() : (value.message || '')
        messageElement.textContent = message
        messageElement.style.display = message ? '' : 'none'

        rendered = value.options || []
        index = Math.max(0, Math.min(rendered.length - 1, index))

        listElement.replaceChildren(...rendered.map((option, position) => {
            let node = createElement('div', `tf-option${position === index ? ' tf-focused' : ''}`, option.label)

            node.addEventListener('click', (event) => {
                event.stopPropagation()
                index = position
                render()
                select()
            })

            return node
        }))
    }

    function move(step) {
        if (!rendered.length) return

        index = (index + step + rendered.length) % rendered.length
        render()
    }

    function select() {
        let option = rendered[index]
        if (!option || !current) return

        current.handlers.onSelect?.(option.value, api, option)
    }

    function horizontal(direction) {
        let option = rendered[index]
        if (!current) return

        current.handlers.onHorizontal?.(direction, option, api)
    }

    function cancel() {
        if (!current) return

        let onCancel = current.handlers.onCancel
        close()
        onCancel?.()
    }

    function handleKey(event) {
        if (!current) return

        event.preventDefault?.()
        event.stopPropagation?.()
        event.stopImmediatePropagation?.()

        let key = event.key

        if (key === 'ArrowDown') move(1)
        else if (key === 'ArrowUp') move(-1)
        else if (key === 'ArrowLeft') horizontal(-1)
        else if (key === 'ArrowRight') horizontal(1)
        else if (key === 'Enter' || key === ' ') select()
        else if (key === 'Escape' || key === 'Backspace') cancel()
    }

    function pollGamepads() {
        if (!current || typeof navigator.getGamepads !== 'function') return

        let pads = navigator.getGamepads() || []

        for (let pad of pads) {
            if (!pad) continue

            for (let button of pad.buttons || []) {
                let key = PAD_KEYS[button.index]
                if (!key) continue

                let pressed = button.pressed || button.value > 0.5

                if (pressed && !padHeld.has(key)) {
                    padHeld.add(key)
                    handleKey({ key })
                } else if (!pressed) {
                    padHeld.delete(key)
                }
            }
        }
    }

    function attach() {
        keydownListener = (event) => handleKey(event)
        keyupListener = (event) => {
            if (!current) return

            event.preventDefault()
            event.stopPropagation()
            event.stopImmediatePropagation()
        }

        document.addEventListener('keydown', keydownListener, true)
        document.addEventListener('keyup', keyupListener, true)

        if (typeof navigator.getGamepads === 'function') {
            padTimer = setInterval(pollGamepads, 100)
        }
    }

    function detach() {
        if (keydownListener) {
            document.removeEventListener('keydown', keydownListener, true)
            keydownListener = null
        }

        if (keyupListener) {
            document.removeEventListener('keyup', keyupListener, true)
            keyupListener = null
        }

        if (padTimer) {
            clearInterval(padTimer)
            padTimer = null
        }

        padHeld.clear()
    }

    const api = {
        close,
        update(nextModel) {
            if (!current) return
            current.model = nextModel
            render()
        }
    }

    function open(nextModel, handlers = {}) {
        ensureMounted()

        if (current) close()

        current = { model: nextModel, handlers }
        index = 0

        host.classList.toggle('tf-side', layout() === 'side')
        host.classList.remove('tf-hidden')
        render()
        attach()

        return api
    }

    function close() {
        if (!current) return

        current = null
        detach()
        if (host) host.classList.add('tf-hidden')
    }

    function destroy() {
        close()
        if (host) host.remove()
        host = null
        shadow = null
    }

    return {
        open,
        close,
        destroy,
        update: api.update,
        isOpen: () => !!current
    }
}

Object.assign(exports, { createDialog, createTimerBadge, createRewindShade })
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolDialog = {}))
