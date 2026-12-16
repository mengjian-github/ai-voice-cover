// Expose the package's embedded WASM factory to our offline worker instead of registering its realtime AudioWorklet.
import fs from 'node:fs';
const code=fs.readFileSync('node_modules/signalsmith-stretch/SignalsmithStretch.mjs','utf8');
const cut=code.indexOf('function registerWorkletProcessor');
if(cut<0)throw Error('Check Signalsmith module version');
fs.mkdirSync('public/dsp',{recursive:true});
fs.writeFileSync('public/dsp/stretch.js',code.slice(0,cut));
