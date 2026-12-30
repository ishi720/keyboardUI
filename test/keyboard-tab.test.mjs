import test from 'node:test';
import assert from 'node:assert/strict';

class ClassListStub {
    #classes = new Set();

    constructor(initial = '') {
        for (const cls of initial.split(/\s+/).filter(Boolean)) {
            this.#classes.add(cls);
        }
    }

    add(...tokens) {
        for (const t of tokens) this.#classes.add(t);
    }

    remove(...tokens) {
        for (const t of tokens) this.#classes.delete(t);
    }

    toggle(token, force) {
        if (force === undefined) {
            if (this.#classes.has(token)) {
                this.#classes.delete(token);
                return false;
            }
            this.#classes.add(token);
            return true;
        }
        if (force) {
            this.#classes.add(token);
            return true;
        }
        this.#classes.delete(token);
        return false;
    }

    contains(token) {
        return this.#classes.has(token);
    }

    toArray() {
        return [...this.#classes];
    }

    get 0() {
        return this.toArray()[0];
    }
}

class ElementStub {
    constructor(tagName, { id = '', className = '' } = {}) {
        this.tagName = tagName.toUpperCase();
        this.id = id;
        this.innerText = '';
        this.children = [];
        this.listeners = new Map();
        this.style = {};
        this._className = className;
        this.classList = new ClassListStub(className);
    }

    get className() {
        return this.classList.toArray().join(' ');
    }

    set className(val) {
        this.classList = new ClassListStub(val);
    }

    setAttribute(name, value) {
        if (name === 'class') {
            this.className = value;
        } else {
            this[name] = value;
        }
    }

    set innerHTML(val) {
        if (val === '') this.children = [];
    }

    appendChild(child) {
        this.children.push(child);
        return child;
    }

    addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(fn);
    }

    dispatchEvent(event) {
        for (const fn of this.listeners.get(event.type) || []) {
            fn(event);
        }
    }
}

function createDomEnvironment() {
    const elementsById = new Map();
    const keyboardContainer = new ElementStub('div', { id: 'keyboard' });

    for (const id of [
        'timerDisplay',
        'correctCountDisplay',
        'missCountDisplay',
        'originalTextDisplay',
        'inputKeywordDisplay',
        'toggleAssistChk',
        'retryBtn',
    ]) {
        const el = new ElementStub(id === 'toggleAssistChk' ? 'input' : 'div', { id });
        elementsById.set(id, el);
    }
    elementsById.set('keyboard', keyboardContainer);

    const keyCodes = ['Tab', 'ShiftLeft', 'KeyA', 'Space'];
    for (const code of keyCodes) {
        const keyEl = new ElementStub('div', { className: `key_${code}` });
        keyboardContainer.appendChild(keyEl);
    }

    const docListeners = new Map();
    const winListeners = new Map();

    const documentStub = {
        getElementById(id) {
            if (elementsById.has(id)) return elementsById.get(id);
            for (const containerId of ['originalTextDisplay', 'inputKeywordDisplay']) {
                const container = elementsById.get(containerId);
                const found = container.children.find((c) => c.id === id);
                if (found) return found;
            }
            return null;
        },
        getElementsByClassName(cls) {
            return keyboardContainer.children.filter((el) => el.classList.contains(cls));
        },
        querySelectorAll(selector) {
            if (selector === '#keyboard div') {
                return [...keyboardContainer.children];
            }
            if (selector === '#keyboard div.active') {
                return keyboardContainer.children.filter((el) => el.classList.contains('active'));
            }
            if (selector === '#inputKeywordDisplay span') {
                return [...elementsById.get('inputKeywordDisplay').children];
            }
            if (selector === '#originalTextDisplay span') {
                return [...elementsById.get('originalTextDisplay').children];
            }
            return [];
        },
        createElement(tag) {
            return new ElementStub(tag);
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchEvent(event) {
            for (const fn of docListeners.get(event.type) || []) {
                fn(event);
            }
        },
    };

    const windowStub = {
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, []);
            winListeners.get(type).push(fn);
        },
        dispatchEvent(event) {
            for (const fn of winListeners.get(event.type) || []) {
                fn(event);
            }
        },
    };

    return { documentStub, windowStub, keyboardContainer, elementsById };
}

function makeKeyEvent(type, code, key = code, repeat = false) {
    return {
        type,
        code,
        key,
        repeat,
        defaultPrevented: false,
        preventDefault() {
            this.defaultPrevented = true;
        },
    };
}

test('Tab key calls preventDefault on initial and repeat keydown and clears active on keyup', async () => {
    const { documentStub, windowStub } = createDomEnvironment();
    globalThis.document = documentStub;
    globalThis.window = windowStub;

    const { default: AlphabetKeyboard } = await import('../js/AlphabetKeyboard.js');
    const kb = new AlphabetKeyboard('a ');
    kb.inputList = ['a '];
    kb.currentIndex = 0;
    kb.init();

    // Before startTyping()
    const tabDownBeforeStart = makeKeyEvent('keydown', 'Tab', 'Tab');
    documentStub.dispatchEvent(tabDownBeforeStart);
    assert.equal(tabDownBeforeStart.defaultPrevented, true);

    const tabKeyEl = documentStub.getElementsByClassName('key_Tab')[0];
    assert.equal(tabKeyEl.classList.contains('active'), true);

    documentStub.dispatchEvent(makeKeyEvent('keyup', 'Tab', 'Tab'));
    assert.equal(tabKeyEl.classList.contains('active'), false);

    // During typing, including key repeat (holding Tab)
    kb.startTyping();
    try {
        const tabDownDuringTyping = makeKeyEvent('keydown', 'Tab', 'Tab');
        documentStub.dispatchEvent(tabDownDuringTyping);
        assert.equal(tabDownDuringTyping.defaultPrevented, true);
        assert.equal(tabKeyEl.classList.contains('active'), true);

        const tabRepeat = makeKeyEvent('keydown', 'Tab', 'Tab', true);
        documentStub.dispatchEvent(tabRepeat);
        assert.equal(tabRepeat.defaultPrevented, true);

        documentStub.dispatchEvent(makeKeyEvent('keyup', 'Tab', 'Tab'));
        assert.equal(tabKeyEl.classList.contains('active'), false);
    } finally {
        clearInterval(kb.timerId);
    }
});

test('window blur resets active key highlights, clickStatus, and Shift state', async () => {
    const { documentStub, windowStub } = createDomEnvironment();
    globalThis.document = documentStub;
    globalThis.window = windowStub;

    const { default: AlphabetKeyboard } = await import('../js/AlphabetKeyboard.js');
    const kb = new AlphabetKeyboard('a ');
    kb.inputList = ['a '];
    kb.currentIndex = 0;
    kb.init();

    const shiftKeyEl = documentStub.getElementsByClassName('key_ShiftLeft')[0];
    const tabKeyEl = documentStub.getElementsByClassName('key_Tab')[0];
    const aKeyEl = documentStub.getElementsByClassName('key_KeyA')[0];

    documentStub.dispatchEvent(makeKeyEvent('keydown', 'ShiftLeft', 'Shift'));
    documentStub.dispatchEvent(makeKeyEvent('keydown', 'Tab', 'Tab'));
    assert.equal(kb.isShift, true);
    assert.equal(aKeyEl.innerText, 'A');
    assert.equal(shiftKeyEl.classList.contains('active'), true);
    assert.equal(tabKeyEl.classList.contains('active'), true);

    windowStub.dispatchEvent({ type: 'blur' });

    assert.equal(kb.isShift, false);
    assert.equal(kb.clickStatus, false);
    assert.equal(aKeyEl.innerText, 'a');
    assert.equal(shiftKeyEl.classList.contains('active'), false);
    assert.equal(tabKeyEl.classList.contains('active'), false);
});

test('normal typing still advances and clears active state', async () => {
    const { documentStub, windowStub, elementsById } = createDomEnvironment();
    globalThis.document = documentStub;
    globalThis.window = windowStub;

    const { default: AlphabetKeyboard } = await import('../js/AlphabetKeyboard.js');
    const kb = new AlphabetKeyboard('a ');
    kb.inputList = ['a '];
    kb.currentIndex = 0;
    kb.init();
    kb.startTyping();

    try {
        const keyADown = makeKeyEvent('keydown', 'KeyA', 'a');
        documentStub.dispatchEvent(keyADown);
        assert.equal(keyADown.defaultPrevented, false);

        const aKeyEl = documentStub.getElementsByClassName('key_KeyA')[0];
        assert.equal(aKeyEl.classList.contains('active'), true);
        assert.equal(kb.correctCount, 1);
        assert.equal(elementsById.get('correctCountDisplay').innerText, '正: 1');

        documentStub.dispatchEvent(makeKeyEvent('keyup', 'KeyA', 'a'));
        assert.equal(aKeyEl.classList.contains('active'), false);
    } finally {
        clearInterval(kb.timerId);
    }
});
