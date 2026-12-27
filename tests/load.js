/* Loads the data and engine files the way the page does, without a browser. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...page.matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]);
const styles = [...page.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)"/g)].map((m) => m[1]);

const context = vm.createContext({});
for (const file of scripts.filter((f) => !f.startsWith('js/app/')))
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
const get = (name) => vm.runInContext(name, context);

module.exports = { root, scripts, styles, get };
