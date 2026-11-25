'use strict';
// BG Sim version: package.json "version" (the one place to change it). Shown as "v0.1" (major.minor; patch only if not 0).
const { version } = require('../package.json');
const [maj, min, patch] = version.split('.');
const VERSION_TEXT = 'v' + maj + '.' + min + (patch && patch !== '0' ? '.' + patch : '');
module.exports = { VERSION: version, VERSION_TEXT };
