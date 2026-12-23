# Bonfire STACK

![Bonfire STACK running the Glass Garden demo in the DM skin, with the Strudel code docked on the right](docs/screenshot.png)

A browser modular synth rack that writes [Strudel](https://strudel.cc) code. Patch cables between
Eurorack-style modules, turn knobs, and the dock at the bottom shows the Strudel pattern being
played: the exact code. Copy it, or hit **OPEN IN STRUDEL**, and it runs unchanged on strudel.cc.

Named after *máglyarakás*, the Hungarian "bonfire stack" dessert: layers of brioche, apple and
torched meringue, a lot like layers of patterns.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # compiles every demo + module and evaluates the code with the real Strudel transpiler
npm run build      # static site in dist/ — upload anywhere, any sub-path works (base: './')
```

Handy URL switches: `#demo=acid-breakfast` opens a demo, `?skin=midnight` picks a skin,
`?nosplash` skips the welcome dialog.

## How it works

Cables carry **patterns**, not audio: a module chain compiles to a Strudel method chain.

| jack     | carries                                  | becomes                                |
|----------|------------------------------------------|----------------------------------------|
| PATTERN  | sound events                             | `s("bd ~ sd ~").lpf(800)`              |
| PITCH    | notes (also playable on their own)       | `n("0 2 4").scale("C3:minor")`         |
| RHYTHM   | structure only                           | `.struct("x ~ x x*2")`                 |
| CV       | a 0–1 signal                             | `.lpf(sine.slow(4).rangex(400, 3200))` |
| CLOCK    | step length                              | sequencer `.fast()` / `.slow()`        |

- `src/core/compile.js` walks back from OUTPUT (and every PAGE OUT / MIDI OUT) and compiles each module once. An output that
  feeds several inputs is hoisted into a `const`. Cycles are refused when you connect.
- `src/core/engine.js` evaluates that same code with Strudel's REPL. Knob moves re-evaluate
  (debounced), and Strudel swaps patterns phase-locked, so nothing drops.
- The sample prebake mirrors strudel.cc's exactly, so every default sound name in the code exists there too.
  User packs become `samples('…')` lines. Local files are flagged in the code as not portable.
- OUTPUT's volume and mute work on the audio output, so they are deliberately **not** in the code.

## Modules

57 modules, in two groups. If you want your patch to keep running on strudel.cc, stick to the
first table.

### Strudel compatible (38)

These compile to plain Strudel: the code in the dock runs unchanged on strudel.cc.

| module | category | what it does |
|--------|----------|--------------|
| CLOCK | Time | Master tempo; its jacks set the step length of whatever they patch into |
| GEARS | Time | Four clocks in one: each channel turns the beat by a ratio (x3 triplets, x5, /3...), with tick outputs for gates |
| CHAIN | Time | Song mode: plays up to eight patched parts in the order you write |
| TIDE | Time | Slows one chain down (up to /16) without touching the CLOCK; stretches its swells and fades to match |
| DRIFT | Time | Music for Airports loops: each slice of the bar repeats on its own prime-length loop, locked to the CLOCK |
| SEQ-16 | Rhythm | Sixteen-step trigger sequencer with rests and x2 / x4 rolls |
| BEATS | Rhythm | Four-lane, sixteen-step drum grid with a drum-machine bank picker |
| TERRAIN | Rhythm | Drum map: drag a puck across 25 grooves to morph between them, FILL decides how busy each drum is |
| EUCLID | Rhythm | Spreads a number of hits as evenly as possible over a number of steps |
| FORK | Rhythm | Coin-flip splitter: every hit or note goes out A or B, with BIAS for the odds and LOOP to keep the flips |
| LOGIC | Rhythm | Mixes two rhythms into a third, step by step: AND, OR, XOR, A-B and their flips (NAND, NOR, XNOR) |
| MELODY | Pitch | Up to sixteen-step note sequencer locked to a scale |
| ARP | Pitch | Plays a four-chord progression one note at a time |
| CHORDS | Pitch | Chord progressions: pick a mood (BASIC) or build your own (ADVANCED) |
| TURING | Pitch | Random looping sequencer: lets melodies mutate, then KEEP locks the one you like |
| OCTAVE | Pitch | Shifts every note passing through it up or down by octaves; DOUBLE plays the original and the shifted copy together |
| HARMONY | Pitch | Adds an in-key harmony voice (SWEET 3rd, POWER 5th, OPEN 6th) above or below every note |
| VOICE | Sound | The basic sound maker: an oscillator or any sample from the library |
| SUB DRONE | Sound | Huge, slow, deep bass drone (sub sine plus detuned saws) |
| BREATHE | Sound | A chord that plays itself: up to 8 voices swelling in and fading out on their own slow loops; own chord or follows CHORDS |
| THEREMIN | Sound | Gliding lead with vibrato, the 1950s sci-fi sound |
| SAMPLER | Sound | Sample player: one-shot, looped to a number of bars, or sliced |
| CHOPPER | Sound | Cuts a sample into slices and sequences them step by step |
| VANDALIZER | Mangle | Breaks patterns on purpose: drops, chops and random tricks |
| FILTER | Shape | Lowpass / highpass / bandpass with resonance and a CV input |
| FILTER ENV | Shape | Opens the filter on every note (brass, plucks, acid squelch) |
| EMBERS FX | Shape | Reverb, tempo-synced delay, bit crush and drive |
| VINTAGE | Shape | Colors the sound like a classic sampler (MPC60, SP-1200, ...) |
| TALK | Shape | Vowel filter: makes any sound say a e i o u, one vowel, a sequence, or picked by an LFO |
| SWIRL | Shape | Phaser and tremolo, both locked to the tempo |
| LFO | Modulate | Slow wave for moving knobs automatically |
| KHAOZ | Modulate | Chaos modulator that never quite repeats itself |
| AUTOMATION | Modulate | Draw or record a knob move over 1 to 16 bars (a filter opening over 8 bars), sent out as CV |
| CV TOOLS | Modulate | Scales, flips, lifts, smooths and combines CV signals before they reach a knob |
| DUCK | Mix | Sidechain pump: dips the input every time the trigger hits |
| MIXER | Mix | Four channels with level, pan, low / high cut and mute |
| OUTPUT | Mix | Master output, volume, meters and scope |
| PAGE OUT | Mix | Sends a rack page straight to the master mix, with its own level and mute (as many as you like) |

### Bonfire STACK only (19)

These use Bonfire's own DSP. They patch like any other module, but a patch that uses even one
of them only plays inside Bonfire STACK. The app flags it: the cards carry a NOT STRUDEL badge,
the faceplates say BONFIRE ONLY, the code view says so at the top and OPEN IN STRUDEL is disabled.

| module | category | what it does |
|--------|----------|--------------|
| TAPE | Effect | Three-head tape echo with a real tape loop: wow, saturation, age |
| FRIDGE | Effect | Freeze pedal: grabs a slice of sound and holds it as a loop or a pad |
| HALO | Effect | Shimmer reverb: the tail climbs an octave on every pass |
| STUTTER | Effect | Beat repeat: machine-guns a slice in time, by button or by trigger |
| MIRAGE | Effect | Chorus, string-ensemble and flanger |
| SCORCH | Effect | Distortion: overdrive, distortion and fuzz, with a speaker cabinet |
| RESONATOR | Effect | Sympathetic strings: drums or noise set six tuned strings ringing, tuned by hand or by a CHORDS |
| COMP | Effect | Bus compressor and limiter: glues a whole mix together or makes drums hit harder |
| MIDI OUT | Output | Plays MELODY, CHORDS, ARP… on a hardware synth over MIDI, in time with the rest |
| STRING | Sound | Plucked string (Karplus-Strong) |
| GROWL | Sound | Saw or square through a filter shaken at audio rate: growls and vowels |
| FOLD | Sound | Wavefolder voice: a sine folded back on itself for bright overtones |
| ACID | Sound | 303-style acid bass line with real slides and accents |
| MODAL | Sound | Struck objects: wood, glass, bell and metal |
| HOOVER | Sound | Seven-saw supersaw and rave hoover stack |
| DRUM | Sound | Drum synth: kick, tom, snare, clap and hat made from scratch |
| GRAIN | Sound | Granular cloud made from any sample |
| FM4 | Sound | Four-operator FM voice with presets (e-pianos, bells, basses) |
| VECTOR | Sound | Vector synth: four waves on the corners of a square, a moving dot morphs between them |

Every module's full help, with its faceplate, is in the app: open the MODULES drawer and click
the **?** on a card.

## MIDI clock out (hardware sync)

Bonfire can be the master clock for a hardware synth: PLAY / STOP start and stop its sequencer or
arp, and the CLOCK knob sets its tempo (24 ticks per quarter note). Chrome / Edge only.

A tested setup, M-Vave FM-1 synth + M-Vave SMK-37 keyboard:

```
  ┌──────────────────────────────┐
  │ PC · Chrome · Bonfire STACK  │
  │ MIDI panel → Clock out       │
  │ Port: "Felucca" (the FM-1)   │
  └──────┬────────────────┬──────┘
         │ USB-C          │ USB-C (optional)
         │ clock, START,  │ knobs, pads, transport
         │ STOP, notes    │ → Bonfire MIDI learn
         ▼                ▲
  ┌──────────────┐    ┌──────────────┐
  │    FM-1      │◄───│   SMK-37     │
  │ synth, set   │3.5 │ keyboard     │
  │ to external  │ mm │ (keys play   │
  │ MIDI sync    │MIDI│  the FM-1)   │
  └──────────────┘    └──────────────┘
```

1. Plug the synth into the computer with its **own USB cable**. A keyboard's 3.5mm / DIN MIDI OUT
   only sends the keyboard's own playing: the SMK-37 does not pass computer MIDI through, so a synth
   hanging off it never sees Bonfire's clock.
2. MIDI panel → **Clock out** → pick the synth's port, press **TEST NOTE** (middle C on all 16
   channels). If the synth plays it, that's the port.
3. Set the synth to follow external / MIDI clock, press PLAY.
4. If the synth sounds ahead of or behind Bonfire, trim **Offset** (ms; positive = later).
   The port and offset are saved in this browser, not in the patch.
5. To play the synth from Bonfire, add a **MIDI OUT** module, patch notes into it and match its
   CHANNEL to the synth's. It uses the clock's port unless you pick another on its screen.

**Turn MIDI off in Bonfire before you plug, unplug or power-cycle MIDI gear.** Hot-plugging with
MIDI on can freeze Chrome and leave the device invisible until it is power-cycled.
Plugging in a USB synth may also make Windows switch its sound output to it (Settings → Sound).

## Writing a module

Add a definition to `src/modules/` and register it in `src/modules/index.js`:

```js
export const wobble = {
  type: 'wobble',            // id prefix: instances are wobble1, wobble2…
  name: 'WOBBLE', title: 'Wobble Thing', category: 'Shape', hp: 8,
  description: 'Shown in the module browser and the ? help.',
  params: {                  // kind: knob | rotary | fader | switch | toggle | select | sound | data
    depth: { kind: 'knob', label: 'DEPTH', min: 0, max: 1, default: 0.5 },
  },
  inputs: { in: { type: 'pattern', label: 'IN' } },
  outputs: { out: { type: 'pattern', label: 'OUT' } },
  layout: [['depth'], ['in:in', 'out:out']],   // rows; also 'widget:x', 'led:x'
  compile(ctx) {             // ctx.p = params, ctx.in(id) = upstream Expr, ctx.global.bpm
    const e = ctx.in('in');
    return { out: e && e.call('vib', ctx.p.depth) };
  },
};
```

Build code with the helpers in `src/core/expr.js` (`fn`, `mini`, `num`, `.call`, `.callIf`),
never by string concatenation. That keeps the printer's line-wrapping and hoisting working. Run
`npm test` afterwards: it evaluates every module through the real Strudel transpiler.

## Skins

Five ship in `public/skins/`. A skin is a `skin.json` plus images, and every key is optional.
The schema is in [public/skins/README.md](public/skins/README.md). Users can load their own skin from a URL or a file
(SKIN menu).

## Credits & licence

- Sound engine: [Strudel](https://codeberg.org/uzu/strudel) (AGPL-3.0). Samples are streamed from the
  strudel.cc CDN (Dirt-Samples, VCSL (CC0), tidal-drum-machines, Salamander piano (CC-BY), GM soundfonts).
- The Torched Meringue demo streams its wobble loop from Freesound: [“1 bar dubstep bass loop”](https://freesound.org/people/shitefromaheight/sounds/128254/) by shitefromaheight (CC0).
- Artwork generated with Higgsfield for this project.
- Bonfire STACK is free software under the **GNU AGPL-3.0**. See `LICENSE`.
