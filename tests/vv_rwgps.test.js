const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createElement(textContent = '') {
  return {
    textContent,
    style: {},
    children: [],
    attributes: {},
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      return siblings?.[siblings.indexOf(this) + 1] || null;
    },
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, handler) { this[type] = handler; },
    appendChild(child) { this.insertBefore(child, null); },
    insertBefore(child, next) {
      child.remove();
      const index = next ? this.children.indexOf(next) : this.children.length;
      this.children.splice(index, 0, child);
      child.parentElement = this;
    },
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
  };
}

function createToolbar(flexDirection) {
  const layersButton = createElement('Layers');
  const layersMenu = createElement();
  layersMenu.appendChild(layersButton);
  const row = createElement();
  row.style = { flexDirection, direction: 'ltr' };
  row.querySelectorAll = () => [layersButton];
  row.appendChild(layersMenu);
  row.appendChild(createElement('Other control'));
  return { row, layersMenu };
}

function startExtension(checked, initialToolbar = null) {
  const layers = [];
  const sources = {};
  const map = {
    getZoom: () => 9,
    getStyle: () => ({ layers }),
    getSource: name => sources[name],
    addSource: (name, source) => { sources[name] = source; },
    getLayer: id => layers.find(layer => layer.id === id),
    addLayer: layer => layers.push(layer),
    setLayoutProperty: (id, property, value) => {
      const layer = layers.find(layer => layer.id === id);
      layer.layout = { ...layer.layout, [property]: value };
    },
    setPaintProperty: () => {},
    on: () => {}
  };
  const target = createElement();
  const mapElement = {
    parentElement: target,
    __reactFiber: { memoizedProps: { mapContext: { mapInstance: map } } }
  };
  let toolbar = initialToolbar;
  const intervals = [];
  const getToggle = () => [...target.children, ...(toolbar?.row.children || [])]
    .find(element => element.id === 'vv-rwgps-floating');
  const document = {
    querySelector(selector) {
      if (selector === '.maplibregl-map') return mapElement;
      if (selector === '[class*="_mapTopRightControl_"]') return toolbar?.row;
      return null;
    },
    getElementById: () => null,
    createElement: () => createElement()
  };
  const storage = {
    vv_rwgps_athleteId: '1',
    vv_ext_1: 'test',
    vv_rwgps_explorerChecked: checked ? '1' : '0'
  };
  const localStorage = {
    getItem: key => storage[key] || null,
    setItem: (key, value) => { storage[key] = value; }
  };
  const listeners = [];
  const window = {
    addEventListener: (type, listener) => { if (type === 'message') listeners.push(listener); },
    postMessage: message => {
      if (message.type === 'vv_fetchTiles') {
        listeners.forEach(listener => listener({
          data: { type: 'vv_tileResponse', response: { ok: true, data: { t: '' } } }
        }));
      }
    }
  };
  const context = {
    document, window, localStorage, location: { pathname: '/routes/new' },
    console, setTimeout: fn => fn(), setInterval: fn => intervals.push(fn),
    getComputedStyle: element => element.style,
    prompt: () => { throw new Error('Unexpected prompt'); }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'vv_rwgps.js'), 'utf8'), context);
  return {
    layers,
    getToggle,
    setToolbar: value => {
      toolbar = value;
      intervals.forEach(tick => tick());
    },
    click: () => getToggle().click({
      preventDefault() {}, stopPropagation() {}
    })
  };
}

test('turning the overlay back on restores hidden layers', () => {
  const extension = startExtension(true);
  assert.ok(extension.layers.length > 0);
  extension.click();
  assert.ok(extension.layers.every(layer => layer.layout.visibility === 'none'));
  extension.click();
  assert.ok(extension.layers.every(layer => layer.layout.visibility === 'visible'));
});

test('turning the overlay on for the first time creates visible layers', () => {
  const extension = startExtension(false);
  assert.equal(extension.layers.length, 0);
  extension.click();
  assert.ok(extension.layers.length > 0);
  assert.ok(extension.layers.every(layer => !layer.layout || layer.layout.visibility !== 'none'));
});

test('the toggle sits immediately left of Layers in the planner’s reversed toolbar', () => {
  const toolbar = createToolbar('row-reverse');
  const extension = startExtension(false, toolbar);
  assert.equal(toolbar.layersMenu.nextElementSibling, extension.getToggle());
  assert.equal(extension.getToggle().getAttribute('aria-checked'), 'false');
  extension.click();
  assert.equal(extension.getToggle().getAttribute('aria-checked'), 'true');
});

test('the floating toggle moves beside Layers when the toolbar appears or is replaced', () => {
  const extension = startExtension(false);
  const toggle = extension.getToggle();
  assert.equal(toggle.style.position, 'absolute');

  const toolbar = createToolbar('row');
  extension.setToolbar(toolbar);
  assert.equal(toggle.nextElementSibling, toolbar.layersMenu);
  assert.equal(toggle.style.position, '');

  const replacement = createToolbar('row-reverse');
  extension.setToolbar(replacement);
  assert.equal(replacement.layersMenu.nextElementSibling, toggle);
  assert.ok(!toolbar.row.children.includes(toggle));
});
