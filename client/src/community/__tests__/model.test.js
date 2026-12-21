import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ageBandOf, levelsFor, buildProfile, buildShare, forbiddenKeys, pairId, DEFAULT_PRIVACY, PRIVACY_LEVELS } from '../model.js';
import { COMMUNITY_FLAGS, communityOn } from '../flags.js';

describe('Community 6.0 — the switch', () => {
  it('every community switch is OFF', () => {
    expect(Object.values(COMMUNITY_FLAGS).every(v => v === false)).toBe(true);
    expect(communityOn()).toBe(false);
  });
});

describe('Community 6.0 — age 14+', () => {
  it('the band from the profile\'s age: under 14 / unknown → no community', () => {
    expect(ageBandOf(30)).toBe('18+'); expect(ageBandOf(18)).toBe('18+');
    expect(ageBandOf(14)).toBe('14-17'); expect(ageBandOf(17)).toBe('14-17');
    expect(ageBandOf(13)).toBeNull(); expect(ageBandOf(undefined)).toBeNull(); expect(ageBandOf('abc')).toBeNull();
    expect(levelsFor('18+')).toEqual(PRIVACY_LEVELS); expect(levelsFor('14-17')).toEqual(['only_me', 'friend']); expect(levelsFor(null)).toEqual([]);
  });
});

describe('Community 6.0 — the profile', () => {
  it('the visibility defaults to ONLY ME; a 14–17 profile is at most friend-visible; under 14 is refused', () => {
    const a = buildProfile({ age: 30, displayName: 'דני' });
    expect(a.ok).toBe(true); expect(a.doc).toEqual({ displayName: 'דני', visibility: DEFAULT_PRIVACY, ageBand: '18+' });
    expect(buildProfile({ age: 15, displayName: 'נועה', visibility: 'forum' }).ok).toBe(false);
    expect(buildProfile({ age: 15, displayName: 'נועה', visibility: 'friend' }).ok).toBe(true);
    expect(buildProfile({ age: 12, displayName: 'קטן' }).errors[0]).toContain('14');
    expect(buildProfile({ age: 30, displayName: 'x', photoUrl: 'data:image/png;base64,AA' }).ok).toBe(false);
  });
});

describe('Community 6.0 — shares: privacy + never medical', () => {
  const base = { owner: 'u1', ageBand: '18+', kind: 'progress_card' };
  it('the level defaults to only me; friend needs a friend; group needs a group', () => {
    expect(buildShare({ ...base, payload: { minutes: 30 } }).doc.level).toBe('only_me');
    expect(buildShare({ ...base, level: 'friend', payload: {} }).ok).toBe(false);
    expect(buildShare({ ...base, level: 'friend', to: 'u2', payload: {} }).ok).toBe(true);
    expect(buildShare({ ...base, level: 'group', payload: {} }).ok).toBe(false);
  });
  it('a 14–17 user shares only with himself / a friend', () => {
    expect(buildShare({ ...base, ageBand: '14-17', level: 'forum', payload: {} }).ok).toBe(false);
    expect(buildShare({ ...base, ageBand: '14-17', level: 'friend', to: 'u2', payload: {} }).ok).toBe(true);
    expect(buildShare({ ...base, ageBand: null, payload: {} }).ok).toBe(false);
  });
  it('pain / physio / scan / images are refused — by the whitelist AND by the deep scan', () => {
    for (const bad of [{ painLevel: 4 }, { physioNotes: 'x' }, { scan: { knee: 90 } }, { repImage: 'data:image/jpeg;base64,xx' }, { clinicalLimits: 1 }, { video: 'x' }]) {
      const r = buildShare({ ...base, payload: { minutes: 30, ...bad } });
      expect(r.ok).toBe(false);
    }
    expect(forbiddenKeys({ a: { b: { painLog: [] } }, photoUrl: 'https://x' })).toEqual(['a.b.painLog']);
    expect(forbiddenKeys({ text: 'data:image/png;base64,AA' })).toEqual(['text (data:)']);
    expect(buildShare({ ...base, payload: { minutes: 30, workouts: 4, accuracyPct: 84, title: 'השבוע שלי', exercises: ['פלאנק'] } }).ok).toBe(true);
  });
  it('a pair id is the same from both sides', () => {
    expect(pairId('bob', 'alice')).toBe('alice_bob'); expect(pairId('alice', 'bob')).toBe('alice_bob');
  });
});

describe('Community 6.0 — the IRON LAW: complete separation', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const communityDir = join(here, '..');
  const srcDir = join(communityDir, '..');
  const files = (dir) => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });
  it('the community imports from outside its folder ONLY an explicit list of shared modules, used AS IS — never game mode, Training.jsx, the coach brain\'s internals or the app\'s switches', () => {
    // (6.5, the owner: "the app's coach for two — a separate layer that calls the existing coach as is") — read-only use
    // (6.5 v3, the owner: "a full workout around a shared goal from the existing catalog" + "the existing coach at the solo
    // level, no coach code / Training.jsx edited") — the catalog, the body profile, the sport contexts and the professional
    // coach hook (hooks/training/useExpertExecution — a shared module, NOT Training.jsx) are read / called AS IS
    const ALLOWED = ['context/AuthContext', 'services/firebase', 'index.css', 'hooks/usePose', 'hooks/useSpeech', 'utils/aiCoach', 'utils/exerciseAnalysis',
      'engine/catalog/planBuilder', 'engine/catalog/sessionPlanner', 'engine/limbProfile', 'engine/sports/sportLibrary', 'hooks/training/useExpertExecution',
      'utils/api'];   // (6.3 moderation: the app's own authFetch / apiUrl — the token to the server, as is)
    const forbidden = /(pages\/Training|engine\/(coachBrain|game)|components\/(game|clinic)|hooks\/(usePhoneLink|useBallTracker|useCrutchDetection|usePlayerDetection|useAICoach)|config\/features)/;
    for (const f of files(communityDir).filter(f => /\.(js|jsx)$/.test(f) && !f.includes('__tests__'))) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(forbidden);
      for (const m of src.matchAll(/from ['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const abs = resolve(dirname(f), m[1]);
        if (abs.startsWith(communityDir)) continue;                                   // the community's own files
        const rel = abs.slice(srcDir.length + 1).split(String.fromCharCode(92)).join('/').replace(/\.(jsx?|css)$/, '');
        expect(ALLOWED.includes(rel) || ALLOWED.includes(`${rel}.css`), `${f} → ${m[1]}`).toBe(true);
      }
    }
  });
  it('the community uses NO style class the app does not already use — the live site\'s CSS stays the same (Tailwind scans every file)', () => {
    const own = files(communityDir).filter(f => /\.jsx$/.test(f)).map(f => readFileSync(f, 'utf8')).join('\n');
    const cls = new Set();
    for (const m of own.matchAll(/className="([^"]+)"/g)) m[1].split(/\s+/).filter(Boolean).forEach(c => cls.add(c));
    const app = files(srcDir).filter(f => /\.(js|jsx)$/.test(f) && !f.startsWith(communityDir)).map(f => readFileSync(f, 'utf8')).join('\n');
    expect([...cls].filter(c => !app.includes(c))).toEqual([]);
  });
  // (the exclamation mark is built from its code: this very file must not contain one before a utility name either)
  it('no JS expression that Tailwind reads as a class (6.3: an exclamation + "visible" made the live CSS change)', () => {
    const UTIL = new RegExp(String.fromCharCode(33) + ' ?(visible|invisible|collapse|hidden|block|inline|flex|grid|contents|table|static|fixed|absolute|relative|sticky|truncate|italic|underline|uppercase|lowercase|capitalize|isolate|container|grow|shrink|transform|filter|border|rounded|shadow|outline|ring|blur|invert|grayscale|sepia|resize|snap|transition|antialiased)(?![A-Za-z0-9_$])');
    for (const f of files(communityDir).filter(f => /\.(js|jsx)$/.test(f) && !f.includes('__tests__'))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(UTIL);
    }
  });
  // (6.6: the word for a display utility in a COMMENT changed the live CSS — Tailwind reads every word, comments + tests
  // included) — a bare utility word anywhere in the community must already be a word of the app itself
  it('no bare Tailwind utility word in the community (code, comments, tests) that the app does not already have', () => {
    const WORDS = 'visible|invisible|collapse|hidden|block|inline|flex|grid|contents|table|static|fixed|absolute|relative|sticky|truncate|italic|underline|uppercase|lowercase|capitalize|isolate|container|grow|shrink|transform|filter|border|rounded|shadow|outline|ring|blur|invert|grayscale|sepia|resize|transition|antialiased|ordinal|lining-nums|diagonal-fractions|sr-only|not-sr-only|subpixel-antialiased|break-all|break-words|break-normal|uppercase|normal-case|overline|line-through|no-underline|truncate|flow-root|list-item'.split('|');
    // whole tokens as Tailwind sees them (a class with a screen prefix is another token): split on spaces, quotes, brackets, punctuation
    const words = (txt) => new Set(txt.split(/[\s'"`(){}[\],;=<>]+/).map(w => w.replace(/[.]+$/, '')));
    const app = words(files(srcDir).filter(f => /\.(js|jsx)$/.test(f) && !f.startsWith(communityDir)).map(f => readFileSync(f, 'utf8')).join('\n'));
    const own = files(communityDir).filter(f => /\.(js|jsx)$/.test(f))                      // (this file too — its word list is one token)
      .concat(files(join(srcDir, '..', 'harness', 'community')).filter(f => /\.(js|jsx|mjs)$/.test(f)));
    for (const f of own) {
      const bad = [...words(readFileSync(f, 'utf8'))].filter(w => WORDS.includes(w) && !app.has(w));
      expect(bad, f).toEqual([]);
    }
  });
  it('nothing in the app imports the community (it is not in the app\'s build)', () => {
    const app = files(srcDir).filter(f => /\.(js|jsx)$/.test(f) && !f.startsWith(communityDir));
    for (const f of app) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from ['"][^'"]*community\//);
  });
});
