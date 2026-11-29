// TALK: Strudel's formant filter (.vowel) makes any sound say a e i o u. One vowel, a row of up
// to eight spread across the bar (FAST), one per bar (SLOW), or picked by a CV.
import { mini, raw } from '../core/expr.js';
import { num } from './helpers.js';

export const VOWELS = ['a', 'e', 'i', 'o', 'u'];
export const TALK_SLOTS = 8;
export const TALK_MODES = [{ v: 'one', l: 'ONE' }, { v: 'fast', l: 'FAST' }, { v: 'slow', l: 'SLOW' }];

// The vowels in play (ONE = just the first slot).
export function talkSlots(p) {
  const all = (Array.isArray(p.vowels) ? p.vowels : []).map((v) => (VOWELS.includes(v) ? v : 'a'));
  while (all.length < TALK_SLOTS) all.push('a');
  return p.mode === 'one' ? all.slice(0, 1) : all.slice(0, Math.max(1, Math.min(TALK_SLOTS, Math.round(p.length ?? 4))));
}

export const talk = {
  type: 'talk',
  name: 'TALK',
  title: 'Vowel Filter',
  category: 'Shape',
  hp: 10,
  description: 'Makes any sound talk: a vowel filter that shapes the sound the way your mouth shapes "aah", "eeh", "iih", "ooh" and "uuh". Best on bright sounds (saws, squares, GROWL, HOOVER, noisy drums); on a soft sine there is little to shape. Click a letter to change it (right-click goes back). ONE: every note says the first vowel. FAST: the vowels are spread across each bar, so a line sings "ah-eh-ih-oh" as it plays. SLOW: one vowel per bar, round and round. LENGTH = how many of the eight vowels are used. Patch an LFO into CV and it picks the vowel instead (a slow SAW walks through them in order). Each note keeps its vowel to the end: for a smooth "wah" inside one note use FILTER or GROWL.',
  params: {
    vowels: { kind: 'data', default: ['a', 'e', 'i', 'o', 'u', 'o', 'i', 'e'], structural: true },
    mode: { kind: 'switch', label: 'MODE', options: TALK_MODES, default: 'fast', structural: true },
    length: { kind: 'knob', label: 'LENGTH', min: 1, max: TALK_SLOTS, default: 4, step: 1, structural: true },
  },
  inputs: { in: { type: 'pattern', label: 'IN' }, cv: { type: 'cv', label: 'CV' } },
  outputs: { out: { type: 'pattern', label: 'OUT' } },
  layout: [['widget:talkSlots'], ['mode'], ['length'], ['in:in', 'in:cv', 'out:out']],
  compile(ctx) {
    const e = ctx.in('in');
    if (!e) return { out: null };
    const slots = talkSlots(ctx.p);
    const cv = ctx.in('cv');
    if (cv && slots.length > 1) {
      // the LFO picks a slot: 0..n-1 (the top end kept just under n so it never runs off the list)
      const list = raw(`[${slots.map((v) => JSON.stringify(v)).join(', ')}]`);
      return { out: e.call('vowel', cv.call('range', num(0), num(slots.length - 0.001)).call('pick', list)) };
    }
    if (slots.length === 1) return { out: e.call('vowel', mini(slots[0])) };
    const seq = ctx.p.mode === 'slow' ? `<${slots.join(' ')}>` : slots.join(' ');
    return { out: e.call('vowel', mini(seq)) };
  },
};
