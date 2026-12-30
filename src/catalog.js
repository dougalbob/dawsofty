export const categories = [
  { name: 'All library', icon: '▦', count: 18 },
  { name: 'Audio Utilities', icon: '⌘', count: 3 },
  { name: 'Composing tools', icon: '♬', count: 1 },
  { name: 'DAWs', icon: '▤', count: 2 },
  { name: 'Drums', icon: '◉', count: 3 },
  { name: 'Guitar Amp Modellers', icon: '⌁', count: 4 },
  { name: 'IRs', icon: '◉', count: 1 },
  { name: 'Mix Plugins', icon: '☷', count: 3 },
  { name: 'Native Instruments', icon: '◈', count: 1 },
  { name: 'Piano and Keys', icon: '♬', count: 0 },
  { name: 'R2R System patching', icon: '⚙', count: 0 },
  { name: 'Vocals', icon: '♫', count: 0 }
];
export const products = [
  {id:1,name:'Archetype: Gojira',maker:'Neural DSP',category:'Guitar Amp Modellers',group:'Guitar',version:'1.0',date:'2026-01-15',kind:'Amp suite',size:'1.8 GB',color:'violet',art:'⚡',description:'A modern high-gain guitar suite with a focused collection of amp, cab and effects tones.'},
  {id:2,name:'EZX Post Metal',maker:'Toontrack',category:'Drums',group:'EZX libraries',version:'—',date:'2026-02-15',kind:'Drum library',size:'8.4 GB',color:'rust',art:'◉',description:'A broad palette of cinematic, weighty drum sounds for heavy and atmospheric productions.'},
  {id:3,name:'FabFilter Total Bundle',maker:'FabFilter',category:'Mix Plugins',group:'Plugin Bundles',version:'2026.10',date:'2026-03-15',kind:'Plugin bundle',releaseGroup:'R2R',size:'452 MB',color:'blue',art:'ƒ',description:'A collection of creative and mixing tools designed for a clear, modern workflow.'},
  {id:4,name:'The Gentleman',maker:'Native Instruments',category:'Native Instruments',group:'Kontakt Libraries / Piano and Keys',version:'1.2',date:'2026-04-15',kind:'Kontakt instrument',size:'5.2 GB',color:'gold',art:'♬',description:'A characterful upright piano instrument, presented as a reusable library entry.'},
  {id:5,name:'Cubase 16',maker:'Steinberg',category:'DAWs',group:'Steinberg Cubase',version:'16.0.5',date:'2026-05-15',kind:'DAW',size:'—',color:'teal',art:'◩',description:'A complete digital audio workstation for recording, composing and mixing.'},
  {id:6,name:'Parallax X',maker:'Neural DSP',category:'Guitar Amp Modellers',group:'Bass',version:'1.0',date:'2026-06-15',kind:'Bass amp suite',size:'1.1 GB',color:'green',art:'〰',description:'A multiband bass distortion and amp-shaping suite for detailed low-end design.'},
  {id:7,name:'Scaler 3',maker:'Scaler Music',category:'Composing tools',group:'Composing tools',version:'3.4',date:'2026-07-15',kind:'Composition tool',releaseGroup:'R2R',size:'2.3 GB',color:'pink',art:'◌',description:'A harmony and composition companion for exploring chords and musical ideas.'},
  {id:8,name:'SpectraLayers 13',maker:'Steinberg',category:'Audio Utilities',group:'Audio utilities',version:'13.0.40',date:'2026-08-15',kind:'Audio utility',size:'3.6 GB',color:'cyan',art:'▥',description:'An audio editing environment for visualizing and working with sound layers.'},
  {id:9,name:'EZX Fusion',maker:'Toontrack',category:'Drums',group:'EZX libraries',version:'—',date:'2026-09-15',kind:'Drum library',size:'6.7 GB',color:'orange',art:'◉',description:'A versatile drum collection for modern productions across multiple styles.'},
  {id:10,name:'Studio Pro 8',maker:'Fender',category:'DAWs',group:'DAWs',version:'8.2.2',date:'2026-10-15',kind:'DAW',size:'—',color:'red',art:'◧',description:'A music production workspace for recording, arranging and mixing.'},
  {id:11,name:'Melda Complete Bundle',maker:'MeldaProduction',category:'Mix Plugins',group:'Plugin Bundles',version:'18.00',date:'2026-11-15',kind:'Plugin bundle',size:'1.2 GB',color:'purple',art:'M',description:'A wide-ranging collection of audio effects and production tools.'},
  {id:12,name:'Darkglass Ultra',maker:'Neural DSP',category:'Guitar Amp Modellers',group:'Bass',version:'3.0',date:'2026-12-15',kind:'Bass amp suite',size:'980 MB',color:'slate',art:'◒',description:'A bass-focused amp and effects suite with a distinctive modern voice.'},
  {id:13,name:'EZX Acoustic Songwriter',maker:'Toontrack',category:'Drums',group:'EZX libraries',version:'—',date:'2026-01-15',kind:'Drum library',size:'3.1 GB',color:'sand',art:'◉',description:'An acoustic drum library tailored to songwriter-oriented arrangements.'},
  {id:14,name:'Duck',maker:'Devious Machines',category:'Mix Plugins',group:'Single Plugins / Compression',version:'2.0.30',date:'2026-02-15',kind:'Dynamics plugin',size:'186 MB',color:'lime',art:'↗',description:'A rhythmic dynamics tool in the single-plugin collection.'},
  {id:15,name:'Helix Stadium Native',maker:'Line 6',category:'Guitar Amp Modellers',group:'Guitar',version:'1.4.1',date:'2026-03-15',kind:'Amp modeller',size:'2.4 GB',color:'blue',art:'⌁',description:'A flexible guitar and bass modelling environment.'},
  {id:16,name:'EZkeys 2',maker:'Toontrack',category:'Native Instruments',group:'Kontakt Libraries / Piano and Keys',version:'2.1.4',date:'2026-04-15',kind:'Keys instrument',size:'7.8 GB',color:'brown',art:'♬',description:'A songwriting-focused keyboard instrument and composing tool.'},
  {id:17,name:'Toneforge DI Match',maker:'Joey Sturgis Tones',category:'Audio Utilities',group:'Audio utilities',version:'1.0.4',date:'2026-05-15',kind:'Utility plugin',size:'314 MB',color:'amber',art:'⟷',description:'A utility for matching direct-input guitar tones.'},
  {id:18,name:'Quantum Speaker CV30',maker:'Neutron Studios',category:'IRs',group:'Guitar Cab IRs',version:'—',date:'2026-06-15',kind:'Cabinet impulse response',size:'—',color:'silver',art:'◉',description:'Cabinet impulse response collection. Additional folders and files can be indexed as the library grows.'}
];

// Demo-only rich instructions: the sample catalogue shows the Markdown subset the
// product editor supports (headings, lists, code, bold) without needing a server.
const demoInstructions = {
  2: [
    '## Before you start',
    '',
    '- Close your DAW before you move any files.',
    '- Have the expansion pack archive ready to extract.',
    '',
    '## Steps',
    '',
    '1. Extract the archive until you have a folder similar to the release notes.',
    '2. Move the **EZX3_PostMetal** folder into your Toontrack folder:',
    '',
    '```',
    'C:\\Toontrack\\EZDrummer',
    '```',
    '',
    '3. Restart your DAW. The pack appears under *Drums* in the EZX browser.',
    '',
    '> Expansion packs are already patched: you only need to move the folders.'
  ].join('\n')
};

// Demo-only tags so the sample catalogue shows badges, filtering, and the tag picker.
const demoTags = {
  1: ['Guitar', 'Plugin bundle'],
  2: ['Drums', 'Drum Library', 'Samples'],
  3: ['Plugin bundle', 'EQ', 'Compressor', 'Reverb', 'Delay', 'Modulation'],
  4: ['Piano', 'Kontakt', 'Samples'],
  5: ['DAW'],
  6: ['Bass', 'Guitar', 'Plugin bundle'],
  7: ['Utility'],
  8: ['Audio editor', 'Utility'],
  9: ['Drums', 'Drum Library', 'Samples'],
  10: ['DAW'],
  11: ['Plugin bundle', 'EQ', 'Compressor', 'Reverb', 'Modulation'],
  12: ['Bass', 'Plugin bundle'],
  13: ['Drums', 'Drum Library'],
  14: ['Compressor', 'Utility'],
  15: ['Guitar', 'Bass', 'Plugin bundle'],
  16: ['Piano', 'E.Piano', 'Kontakt'],
  17: ['Guitar', 'Utility'],
  18: ['Guitar', 'Samples']
};
for (const product of products) {
  product.tags = (demoTags[product.id] || []).map((name) => ({ id: '', name }));
  product.instructions = demoInstructions[product.id] || '';
}

// Demo-only community star ratings, so the sample catalogue shows averages on
// cards without a server. sum/count are other people's ratings; the visitor's
// own rating (kept in localStorage) is added on top by App.svelte, matching how
// the real average includes every provisioned account's rating.
export const demoRatingSeeds = {
  1: { sum: 13, count: 3 },
  2: { sum: 8, count: 2 },
  3: { sum: 25, count: 5 },
  4: { sum: 9, count: 2 },
  5: { sum: 7, count: 2 },
  8: { sum: 11, count: 3 },
  11: { sum: 12, count: 3 },
  12: { sum: 4, count: 1 },
  15: { sum: 14, count: 3 }
};
