// Static game rules: progression, unlocks, quests, achievements, shop.
// Every quest/achievement is a threshold on a lifetime counter, so the engine
// only has to bump counters and everything else follows.

export const NICHES = [
  { id: 'tech', name: 'Tech & gadgets' }, { id: 'ai', name: 'AI & software' }, { id: 'gaming', name: 'Gaming' },
  { id: 'education', name: 'Education & explainers' }, { id: 'science', name: 'Science' }, { id: 'business', name: 'Business & startups' },
  { id: 'finance', name: 'Money & investing' }, { id: 'fitness', name: 'Fitness & health' }, { id: 'food', name: 'Food & cooking' },
  { id: 'lifestyle', name: 'Lifestyle & productivity' }, { id: 'beauty', name: 'Beauty & fashion' }, { id: 'travel', name: 'Travel' },
  { id: 'music', name: 'Music' }, { id: 'art', name: 'Art & design' }, { id: 'comedy', name: 'Comedy & commentary' },
  { id: 'writing', name: 'Books & writing' }, { id: 'parenting', name: 'Parenting & family' }, { id: 'general', name: 'A bit of everything' },
];

export const ARCHETYPES = [
  { id: 'educator', name: 'The Educator', blurb: 'You make people smarter in less time than they expected.', skill: 'story' },
  { id: 'entertainer', name: 'The Entertainer', blurb: 'You make people feel something — usually a laugh.', skill: 'hook' },
  { id: 'storyteller', name: 'The Storyteller', blurb: 'You turn ordinary moments into things people remember.', skill: 'story' },
  { id: 'curator', name: 'The Curator', blurb: 'You find the good stuff so nobody else has to dig.', skill: 'analytics' },
  { id: 'builder', name: 'The Builder', blurb: 'You make things in public and show the messy middle.', skill: 'consistency' },
  { id: 'artist', name: 'The Artist', blurb: 'You have taste, and you are not afraid to use it.', skill: 'package' },
];

export const SKILLS = {
  hook: { id: 'hook', name: 'Hooks', blurb: 'Stopping the scroll' },
  story: { id: 'story', name: 'Storytelling', blurb: 'Holding attention' },
  package: { id: 'package', name: 'Packaging', blurb: 'Titles, covers, captions' },
  consistency: { id: 'consistency', name: 'Consistency', blurb: 'Showing up' },
  community: { id: 'community', name: 'Community', blurb: 'Talking with humans' },
  analytics: { id: 'analytics', name: 'Audience sense', blurb: 'Reading what works' },
};
export const SKILL_XP = [0, 40, 100, 190, 310, 470, 680, 950, 1300, 1750, 2300, 3000];
export function skillLevel(xp) { let l = 1; while (l < SKILL_XP.length && xp >= SKILL_XP[l]) l++; return l; }

// XP needed to go from level n to n+1.
export function xpToNext(level) { const n = level; return 100 + 60 * (n - 1) + 20 * (n - 1) * n; }
export function levelFromXp(xp) {
  let level = 1; let rest = xp;
  while (rest >= xpToNext(level) && level < 99) { rest -= xpToNext(level); level++; }
  return { level, into: rest, need: xpToNext(level) };
}

export const TITLES = [
  [1, 'Lurker'], [2, 'First-Timer'], [3, 'Poster'], [4, 'Regular'], [5, 'Up-and-Comer'], [6, 'Craftsperson'],
  [7, 'Wordsmith'], [8, 'Rising Voice'], [9, 'Storyteller'], [10, 'Pro'], [11, 'Showrunner'], [12, 'Closer'], [13, 'Headliner'], [14, 'Crowd Favourite'], [15, 'Fixture'],
  [16, 'Tastemaker'], [18, 'Household Name'], [20, 'Icon'], [25, 'Legend'], [30, 'Myth'],
];
export function titleFor(level) { let t = TITLES[0][1]; for (const [l, n] of TITLES) if (level >= l) t = n; return t; }

// Apps on the CreatorOS dock. `level` = unlock level (story steps can unlock early).
export const APPS = [
  { id: 'home', name: 'Home', icon: '⌂', level: 1 },
  { id: 'studio', name: 'Studio', icon: '✎', level: 1, blurb: 'Write hooks, drafts and packages. Ship for real.' },
  { id: 'quests', name: 'Quests', icon: '★', level: 1, blurb: 'Story, dailies, bounties, trophies.' },
  { id: 'channels', name: 'Channels', icon: '◉', level: 1, blurb: 'Your real accounts, real numbers, rivals and revenue.' },
  { id: 'gut', name: 'Gut Check', icon: '⚡', level: 2, blurb: 'Two real posts. Which one won? Train your audience sense on live data.' },
  { id: 'cards', name: 'Cards', icon: '▚', level: 2, blurb: 'Hook formulas, formats and algorithm intel you collect.' },
  { id: 'scout', name: 'Scout', icon: '◎', level: 3, blurb: 'Live trend radar. Turn what the internet is talking about into your next piece.' },
  { id: 'sprint', name: 'Sprint', icon: '⏱', level: 3, blurb: 'Five real trending prompts, 90 seconds each. Write a hook for every one and chase your best score.' },
  { id: 'teardown', name: 'Teardown', icon: '✂', level: 4, blurb: 'Dissect real hits and steal their structure.' },
  { id: 'shop', name: 'Shop', icon: '¤', level: 5, blurb: 'Spend coins on packs, streak freezes and CreatorOS themes.' },
  { id: 'series', name: 'Series', icon: '▤', level: 6, blurb: 'Turn one idea into a show. Plan episodes, keep the run alive, earn episode bonuses.' },
  { id: 'inbox', name: 'Inbox', icon: '✉', level: 1 },
  { id: 'profile', name: 'You', icon: '☻', level: 1 },
];
export const FEATURES = [
  { id: 'remix', name: 'Remix', level: 5, where: 'Open any finished piece in the Vault — the Remix picker is at the bottom of its Ship screen', blurb: 'Re-cut a finished piece for a second platform. Your script and hook come across; you rewrite it for the new room.' },
  { id: 'fight', name: 'Title Fight', level: 4, where: 'It is on the Sprint screen, under the Start buttons', blurb: 'Five rounds against one real creator. Their five strongest recent titles, your wording on the same subject, one grader for both.' },
  { id: 'rivals', name: 'Rivals', level: 6, where: 'It lives in Channels, under your accounts', blurb: 'Pick real creators to chase. Their real numbers, on your leaderboard (in Channels).' },
  { id: 'analytics', name: 'Analytics', level: 9, where: 'It lives on the You page', blurb: 'Your own patterns: which hook moves you land, where your drafts lose points, how your gut is trending (in You).' },
  { id: 'bounty3', name: 'Third bounty slot', level: 7, where: 'It is already on the bounty board', blurb: 'One more contract on the board at all times.' },
  { id: 'gauntlet', name: 'Sprint Gauntlet', level: 8, where: 'It is a third button in Sprint', blurb: 'Hard mode in Sprint: ten prompts, sixty seconds each, double loot.' },
  { id: 'stakes', name: 'High Stakes', level: 7, where: 'It is the stake picker under each Gut Check round', blurb: 'Put coins on your Gut Check call. Right doubles it.' },
  { id: 'callshot', name: 'Call Your Shot', level: 10, where: 'It is the wager row above the Start button in Sprint', blurb: 'Bet coins on the rank you will hit in a timed Sprint. Call it right and it pays up to 8 times the stake.' },
  { id: 'encore2', name: 'Double Encore', level: 12, where: 'It shows up after you open an Encore chest', blurb: 'A second Encore board every day, with a rare chest.' },
];
export const LEVEL_REWARDS = { 2: { packs: 1 }, 3: { coins: 50 }, 4: { coins: 70 }, 5: { coins: 100 }, 6: { rare: 1 }, 7: { coins: 150 }, 8: { packs: 1, rare: 1 }, 9: { coins: 200, packs: 1 }, 10: { packs: 2, rare: 1 } };
export function levelReward(level) { return LEVEL_REWARDS[level] || (level % 5 === 0 ? { coins: 150 + level * 10, packs: 1, rare: 1 } : level % 2 === 0 ? { coins: 100 + level * 10, packs: 1 } : { coins: 120 + level * 10 }); }

// Streak ladder: what showing up again tomorrow is worth. Visible on Home so the next rung is never a mystery.
export const STREAK_LADDER = [
  { day: 2, reward: { coins: 20 } }, { day: 3, reward: { packs: 1 } }, { day: 5, reward: { coins: 60 } }, { day: 7, reward: { rare: 1, coins: 50 } },
  { day: 10, reward: { packs: 1, coins: 80 } }, { day: 14, reward: { rare: 1, packs: 1 } }, { day: 21, reward: { rare: 1, coins: 200 } }, { day: 30, reward: { rare: 2, coins: 300 } },
];
export function streakReward(day) { const hit = STREAK_LADDER.find((r) => r.day === day); if (hit) return hit.reward; return day > 30 && day % 7 === 0 ? { rare: 1 } : null; }
export const FAME_TIERS = [[0, 'Unknown'], [100, 'Emerging'], [1000, 'Micro'], [10000, 'Mid-tier'], [100000, 'Macro'], [1000000, 'Mega']];
export function fameTier(n) { let t = FAME_TIERS[0][1]; for (const [v, name] of FAME_TIERS) if (n >= v) t = name; return t; }

const step = (id, text, metric, goal, reward, extra = {}) => ({ id, text, metric, goal, reward, ...extra });

// Story. Chapter 1 is sequential (guided). Later chapters are parallel checklists.
export const CHAPTERS = [
  {
    id: 'c1', name: 'Boot Sequence', sequential: true, intro: 'Mo walks you through your first piece and every tool on the dock, one step at a time.',
    reward: { xp: 150, coins: 50, packs: 1, rare: 1, title: 'Rookie' },
    steps: [
      step('c1_hook', 'Write your first hook in the Studio', 'hooks', 1, { xp: 40, coins: 10 }, { go: 'studio', abs: true }),
      step('c1_b', 'Get a hook to grade B or better (rewrite if you need to)', 'hooks_b', 1, { xp: 40, coins: 10 }, { go: 'studio', abs: true }),
      step('c1_draft', 'Draft the piece', 'drafts', 1, { xp: 50, coins: 10 }, { go: 'studio', abs: true }),
      step('c1_package', 'Package it (title, tags, the works)', 'packages', 1, { xp: 40, coins: 10 }, { go: 'studio', abs: true }),
      step('c1_done', 'Ship it for real — or bank it in the Vault', 'pieces_done', 1, { xp: 80, coins: 40 }, { go: 'studio', abs: true }),
      step('c1_pack', 'Open your first card pack', 'packs_opened', 1, { xp: 20, coins: 5 }, { go: 'cards', abs: true, unlock: 'cards' }),
      step('c1_gut', 'Play 5 rounds of Gut Check', 'gut_played', 5, { xp: 50, coins: 15 }, { go: 'gut', abs: true, unlock: 'gut' }),
      step('c1_scout', 'Scout the real internet: save a trend angle or a real search to your Idea Bank', 'trend_ideas', 1, { xp: 40, coins: 10 }, { go: 'scout', abs: true, unlock: 'scout' }),
      step('c1_teardown', 'Tear down a real hit', 'teardowns', 1, { xp: 60, coins: 15 }, { go: 'teardown', abs: true, unlock: 'teardown' }),
      step('c1_second', 'Finish a second piece', 'pieces_done', 2, { xp: 80, coins: 20, packs: 1 }, { go: 'studio', abs: true }),
    ],
  },
  {
    id: 'c2', name: 'Find Your Voice', after: 'c1', intro: 'Craft reps. No account needed — just you and the blank page.',
    reward: { xp: 300, coins: 100, packs: 1, rare: 1, title: 'Voice' },
    steps: [
      step('c2_s', 'Land an S-rank hook (Studio or Sprint)', 'hooks_s', 1, { xp: 80, coins: 20 }, { go: 'studio', abs: true }),
      step('c2_sprint', 'Finish 3 Hook Sprints', 'sprints', 3, { xp: 90, coins: 25 }, { go: 'sprint', abs: true }),
      step('c2_notes', 'Clear 3 editor\'s notes on a draft', 'notes_fixed', 3, { xp: 80, coins: 20 }, { go: 'studio', abs: true }),
      step('c2_redpen', 'Take a finished draft through a second pass: fix 3 red-pen notes', 'redpen_fixed', 3, { xp: 100, coins: 25 }, { go: 'vault', abs: true }),
      step('c2_kinds', 'Finish pieces in 3 different formats', 'kinds_used', 3, { xp: 120, coins: 30, packs: 1 }, { go: 'studio', abs: true }),
      step('c2_teardowns', 'Tear down 3 real hits', 'teardowns', 3, { xp: 100, coins: 25 }, { go: 'teardown', abs: true }),
      step('c2_gut', 'Hit a 5-streak in Gut Check', 'gut_streak_best', 5, { xp: 80, coins: 20 }, { go: 'gut', abs: true }),
      step('c2_ideas', 'Stock your Idea Bank: 10 ideas captured', 'ideas', 10, { xp: 60, coins: 15 }, { go: 'studio', abs: true }),
      step('c2_five', 'Finish 5 pieces', 'pieces_done', 5, { xp: 150, coins: 40, packs: 1 }, { go: 'studio', abs: true }),
      step('c2_remix', 'Remix a finished piece for a second platform', 'remixes', 1, { xp: 80, coins: 20 }, { go: 'studio', abs: true, unlock: 'remix' }),
    ],
  },
  {
    id: 'c6', name: 'The Workshop', after: 'c2', intro: 'Volume with standards. This is where a voice turns into a body of work.',
    reward: { xp: 600, coins: 250, packs: 2, rare: 1, title: 'Craftsperson' },
    steps: [
      step('c6_hooks', 'Write 25 hooks', 'hooks', 25, { xp: 120, coins: 30 }, { go: 'studio', abs: true }),
      step('c6_s', 'Land 3 S-rank hooks', 'hooks_s', 3, { xp: 150, coins: 40, packs: 1 }, { go: 'studio', abs: true }),
      step('c6_formulas', 'Write hooks with 5 different formula cards', 'formulas_used', 5, { xp: 120, coins: 30 }, { go: 'studio', abs: true }),
      step('c6_words', 'Draft 3,000 words', 'words', 3000, { xp: 150, coins: 40 }, { go: 'studio', abs: true }),
      step('c6_gut', 'Hit a 10-streak in Gut Check', 'gut_streak_best', 10, { xp: 150, coins: 40, packs: 1 }, { go: 'gut', abs: true }),
      step('c6_teardowns', 'Tear down 8 real hits', 'teardowns', 8, { xp: 150, coins: 40 }, { go: 'teardown', abs: true }),
      step('c6_notes', 'Clear 15 editor\'s notes on your drafts', 'notes_fixed', 15, { xp: 150, coins: 40 }, { go: 'studio', abs: true }),
      step('c6_sprint', 'Score 405+ in a Hook Sprint (rank A)', 'sprint_best', 405, { xp: 150, coins: 40, packs: 1 }, { go: 'sprint', abs: true }),
      step('c6_ten', 'Stock the Vault: finish 10 pieces', 'pieces_done', 10, { xp: 250, coins: 60, rare: 1 }, { go: 'studio', abs: true }),
    ],
  },
  {
    id: 'c7', name: 'Range', after: 'c6', intro: 'One idea, many rooms. Learn to say the same true thing in every format the internet has.',
    reward: { xp: 900, coins: 400, packs: 2, rare: 2, title: 'Polymath' },
    steps: [
      step('c7_platforms', 'Make pieces for 4 different platforms', 'platforms_used', 4, { xp: 150, coins: 40 }, { go: 'studio', abs: true }),
      step('c7_kinds', 'Finish pieces in 5 different formats', 'kinds_used', 5, { xp: 200, coins: 50, packs: 1 }, { go: 'studio', abs: true }),
      step('c7_remix', 'Remix 5 finished pieces', 'remixes', 5, { xp: 200, coins: 50 }, { go: 'studio', abs: true }),
      step('c7_drafts', 'Earn an A or better on 10 drafts', 'drafts_a', 10, { xp: 250, coins: 60, packs: 1 }, { go: 'studio', abs: true }),
      step('c7_flow', 'Hold a 10-step flow chain', 'flow_best', 10, { xp: 150, coins: 40 }, { go: 'studio', abs: true }),
      step('c7_series', 'Run a series to 5 episodes', 'series_best', 5, { xp: 250, coins: 60, packs: 1 }, { go: 'series', abs: true }),
      step('c7_25', 'Finish 25 pieces', 'pieces_done', 25, { xp: 400, coins: 100, rare: 1 }, { go: 'studio', abs: true }),
    ],
  },
  {
    id: 'c3', name: 'Go Live', after: 'c1', real: true, intro: 'The real internet. Real accounts, real posts, real numbers. This is the actual game.',
    reward: { xp: 500, coins: 300, packs: 2, rare: 1, title: 'Live' },
    steps: [
      step('c3_link', 'Link a real account in Channels', 'links', 1, { xp: 60, coins: 30 }, { go: 'channels', abs: true }),
      step('c3_ship', 'BOSS — The Publish Button: ship a piece on a real platform and paste the live link', 'shipped', 1, { xp: 300, coins: 150, packs: 1, rare: 1 }, { go: 'studio', abs: true, boss: true }),
      step('c3_engage', 'Leave 5 genuine comments on other creators\' posts', 'engage', 5, { xp: 80, coins: 40 }, { go: 'channels', abs: true }),
      step('c3_stats', 'Check in on a shipped piece: log its real numbers', 'stat_checks', 1, { xp: 60, coins: 30 }, { go: 'studio', abs: true }),
      step('c3_rival', 'Add a real rival to chase', 'rivals', 1, { xp: 40, coins: 20 }, { go: 'channels', abs: true, unlock: 'rivals' }),
      step('c3_fans', 'Gain 10 real followers since you joined', 'fame_gain', 10, { xp: 200, coins: 100, packs: 1 }, { go: 'channels', abs: true }),
    ],
  },
  {
    id: 'c4', name: 'The Gauntlet', after: 'c3', real: true, intro: 'Seven days. Seven ships. Consistency is the cheat code nobody wants to use.',
    reward: { xp: 800, coins: 500, packs: 2, rare: 2, title: 'Relentless' },
    steps: [
      step('c4_streak', 'Reach a 7-day creation streak', 'streak_best', 7, { xp: 250, coins: 120, packs: 1 }, { go: 'home', abs: true }),
      step('c4_ships', 'Ship 7 pieces for real', 'shipped', 7, { xp: 400, coins: 200, packs: 1, rare: 1 }, { go: 'studio', abs: true }),
      step('c4_platforms', 'Ship on 2 different platforms', 'ship_platforms', 2, { xp: 150, coins: 80 }, { go: 'studio', abs: true }),
      step('c4_engage', 'Leave 25 genuine comments', 'engage', 25, { xp: 150, coins: 80 }, { go: 'channels', abs: true }),
      step('c4_views', 'Get a shipped piece past 1,000 real views', 'best_views', 1000, { xp: 300, coins: 150, packs: 1 }, { go: 'studio', abs: true }),
    ],
  },
  {
    id: 'c5', name: '100 True Fans', after: 'c4', real: true, intro: 'The first hundred are the hardest and the ones you will remember.',
    reward: { xp: 1500, coins: 1000, packs: 3, rare: 3, title: 'Somebody' },
    steps: [
      step('c5_fans', 'Gain 100 real followers since you joined', 'fame_gain', 100, { xp: 600, coins: 300, packs: 2, rare: 1 }, { go: 'channels', abs: true }),
      step('c5_ships', 'Ship 30 pieces for real', 'shipped', 30, { xp: 600, coins: 300, packs: 1 }, { go: 'studio', abs: true }),
      step('c5_dollar', 'Earn your first real dollar from content', 'revenue_cents', 100, { xp: 500, coins: 250, packs: 1, rare: 1 }, { go: 'channels', abs: true }),
      step('c5_streak', 'Reach a 30-day creation streak', 'streak_best', 30, { xp: 600, coins: 300, packs: 2 }, { go: 'home', abs: true }),
    ],
  },
];

// Daily pool. `needs` = app/feature that must be unlocked; `real` = needs a linked account.
export const DAILY_POOL = [
  { id: 'd_hooks', text: 'Write 3 hooks graded B or better', metric: 'hooks_b', goal: 3, reward: { xp: 50, coins: 30 }, go: 'studio' },
  { id: 'd_piece', text: 'Finish a piece (ship or bank)', metric: 'pieces_done', goal: 1, reward: { xp: 60, coins: 40 }, go: 'studio' },
  { id: 'd_progress', text: 'Move a long piece forward: write 400 words', metric: 'words', goal: 400, reward: { xp: 60, coins: 40 }, go: 'studio', longform: true },
  { id: 'd_script', text: 'Move a script forward: write 200 words', metric: 'words', goal: 200, reward: { xp: 55, coins: 35 }, go: 'studio', longform: true },   // video creators: a script is spoken, 200 words is 80 seconds
  { id: 'd_notes', text: 'Clear 2 editor\'s notes on a draft', metric: 'notes_fixed', goal: 2, reward: { xp: 45, coins: 25 }, go: 'studio' },
  { id: 'd_improve', text: 'Push a hook up a full grade by rewriting it', metric: 'hook_improve', goal: 1, reward: { xp: 40, coins: 25 }, go: 'studio' },
  { id: 'd_words', text: 'Write 150 words across your drafts', metric: 'words', goal: 150, reward: { xp: 50, coins: 25 }, go: 'studio' },   // only dealt to short-form creators: one script or a few posts
  { id: 'd_ideas', text: 'Capture 3 ideas in the Idea Bank', metric: 'ideas', goal: 3, reward: { xp: 30, coins: 20 }, go: 'studio' },
  { id: 'd_sprint', text: 'Finish a Hook Sprint', metric: 'sprints', goal: 1, reward: { xp: 50, coins: 30 }, go: 'sprint', needs: 'sprint' },
  { id: 'd_gut', text: 'Call 5 Gut Checks correctly', metric: 'gut_correct', goal: 5, reward: { xp: 50, coins: 30 }, go: 'gut', needs: 'gut' },
  { id: 'd_teardown', text: 'Tear down a real hit', metric: 'teardowns', goal: 1, reward: { xp: 50, coins: 30 }, go: 'teardown', needs: 'teardown' },
  { id: 'd_trend', text: 'Save 2 trend angles from Scout', metric: 'trend_ideas', goal: 2, reward: { xp: 40, coins: 25 }, go: 'scout', needs: 'scout' },
  { id: 'd_reply', text: 'Draft 2 replies graded B or better under real posts', metric: 'replies_b', goal: 2, reward: { xp: 45, coins: 25 }, go: 'scout', needs: 'scout' },
  { id: 'd_formula', text: 'Write a hook using a formula card', metric: 'formula_hooks', goal: 1, reward: { xp: 35, coins: 20 }, go: 'studio', needs: 'cards' },
  { id: 'd_ship', text: 'Ship one piece for real', metric: 'shipped', goal: 1, reward: { xp: 120, coins: 60 }, go: 'studio', real: true },
  { id: 'd_engage', text: 'Leave 3 genuine comments on other creators\' posts', metric: 'engage', goal: 3, reward: { xp: 50, coins: 30 }, go: 'channels', real: true },
  { id: 'd_checkin', text: 'Check your real numbers (sync or log)', metric: 'checkins', goal: 1, reward: { xp: 30, coins: 20 }, go: 'channels', real: true },
];
export const DAILY_CHEST = { xp: 100, coins: 50, packs: 1 };

// Encore: an optional second board that opens after the daily chest. Bigger asks, better chest.
export const ENCORE_POOL = [
  { id: 'e_sprint', text: 'Finish a Hook Sprint', metric: 'sprints', goal: 1, reward: { xp: 70, coins: 40 }, go: 'sprint', needs: 'sprint' },
  { id: 'e_sprintb', text: 'Score 360+ in a Hook Sprint (rank B)', metric: 'sprint_b_runs', goal: 1, reward: { xp: 70, coins: 40 }, go: 'sprint', needs: 'sprint' },
  { id: 'e_gut', text: 'Call 4 Gut Checks correctly', metric: 'gut_correct', goal: 4, reward: { xp: 70, coins: 40 }, go: 'gut', needs: 'gut' },
  { id: 'e_gutrun', text: 'Reach a 5-streak in Gut Check', metric: 'gut_run5', goal: 1, reward: { xp: 80, coins: 45 }, go: 'gut', needs: 'gut' },
  { id: 'e_hooka', text: 'Write a hook graded A or better', metric: 'hooks_a', goal: 1, reward: { xp: 70, coins: 40 }, go: 'studio' },
  { id: 'e_teardown', text: 'Tear down a real hit', metric: 'teardowns', goal: 1, reward: { xp: 80, coins: 45 }, go: 'teardown', needs: 'teardown' },
  { id: 'e_notes', text: 'Clear 2 editor\'s notes on a draft', metric: 'notes_fixed', goal: 2, reward: { xp: 70, coins: 40 }, go: 'studio' },
  { id: 'e_dare', text: 'Beat an editor\'s dare on a draft graded A or S', metric: 'dares_done', goal: 1, reward: { xp: 80, coins: 45 }, go: 'vault' },
  { id: 'e_redpen', text: 'Fix 2 red-pen notes on a second pass', metric: 'redpen_fixed', goal: 2, reward: { xp: 80, coins: 45 }, go: 'vault' },
  { id: 'e_ideas', text: 'Bank 2 ideas (Scout, Sprint keeps, or your own)', metric: 'ideas', goal: 2, reward: { xp: 60, coins: 35 }, go: 'scout', needs: 'scout' },
  { id: 'e_words', text: 'Write 150 more words', metric: 'words', goal: 150, reward: { xp: 70, coins: 40 }, go: 'studio' },
  { id: 'e_remix', text: 'Remix a finished piece for another platform', metric: 'remixes', goal: 1, reward: { xp: 70, coins: 40 }, go: 'vault', needs: 'remix' },
  { id: 'e_episode', text: 'Plan 3 episodes for a series', metric: 'series_plans', goal: 3, reward: { xp: 60, coins: 35 }, go: 'series', needs: 'series' },
];
export const ENCORE_CHEST = { xp: 120, coins: 80, rare: 1 };
// The Encore is a short set: each number pays on its own, in the order you finish them, and the third opens the chest.
export const ENCORE_STEPS = [{ packs: 1 }, { coins: 60 }];

// Bounties: endless short contracts. Completing one draws another.
export const BOUNTY_POOL = [
  { id: 'b_a', text: 'Score an A-grade hook', metric: 'hooks_a', goal: 1, reward: { xp: 30, coins: 20 }, go: 'studio' },
  { id: 'b_b2', text: 'Write 2 hooks graded B or better', metric: 'hooks_b', goal: 2, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_short', text: 'Write a B-or-better hook in 9 words or fewer', metric: 'hooks_short_b', goal: 1, reward: { xp: 30, coins: 20 }, go: 'studio' },
  { id: 'b_type', text: 'Write a B-or-better hook that is a Question', metric: 'hooks_type_question', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_type2', text: 'Write a B-or-better Contrarian hook', metric: 'hooks_type_contrarian', goal: 1, reward: { xp: 30, coins: 20 }, go: 'studio' },
  { id: 'b_type3', text: 'Write a B-or-better Story-open hook', metric: 'hooks_type_story', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_type4', text: 'Write a B-or-better Warning hook', metric: 'hooks_type_warning', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_type5', text: 'Write a B-or-better Number/List hook', metric: 'hooks_type_number_list', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_draft', text: 'Complete a draft', metric: 'drafts', goal: 1, reward: { xp: 35, coins: 20 }, go: 'studio' },
  { id: 'b_drafta', text: 'Get a draft to grade A', metric: 'drafts_a', goal: 1, reward: { xp: 45, coins: 25 }, go: 'studio' },
  { id: 'b_piece', text: 'Finish a piece', metric: 'pieces_done', goal: 1, reward: { xp: 45, coins: 30 }, go: 'studio' },
  { id: 'b_words', text: 'Write 150 words', metric: 'words', goal: 150, reward: { xp: 30, coins: 15 }, go: 'studio' },
  { id: 'b_ideas', text: 'Capture 2 ideas', metric: 'ideas', goal: 2, reward: { xp: 20, coins: 10 }, go: 'studio' },
  { id: 'b_gut3', text: 'Win 3 Gut Checks', metric: 'gut_correct', goal: 3, reward: { xp: 25, coins: 15 }, go: 'gut', needs: 'gut' },
  { id: 'b_gutrow', text: 'Win 3 Gut Checks in a row', metric: 'gut_run3', goal: 1, reward: { xp: 35, coins: 20 }, go: 'gut', needs: 'gut' },
  { id: 'b_teardown', text: 'Tear down a real hit', metric: 'teardowns', goal: 1, reward: { xp: 35, coins: 20 }, go: 'teardown', needs: 'teardown' },
  { id: 'b_trend', text: 'Save a trend angle', metric: 'trend_ideas', goal: 1, reward: { xp: 25, coins: 15 }, go: 'scout', needs: 'scout' },
  { id: 'b_reply', text: 'Draft a reply graded B or better under a real post', metric: 'replies_b', goal: 1, reward: { xp: 25, coins: 15 }, go: 'scout', needs: 'scout' },
  { id: 'b_kw', text: 'Run a keyword through the demand radar', metric: 'suggests', goal: 1, reward: { xp: 20, coins: 10 }, go: 'scout', needs: 'scout' },
  { id: 'b_formula', text: 'Use a formula card on a hook', metric: 'formula_hooks', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio', needs: 'cards' },
  { id: 'b_remix', text: 'Remix a finished piece for another platform', metric: 'remixes', goal: 1, reward: { xp: 40, coins: 25 }, go: 'vault', needs: 'remix' },
  { id: 'b_sprint', text: 'Finish a Hook Sprint', metric: 'sprints', goal: 1, reward: { xp: 40, coins: 25 }, go: 'sprint', needs: 'sprint' },
  { id: 'b_sprinta', text: 'Finish a Hook Sprint at rank A or better', metric: 'sprint_a_runs', goal: 1, reward: { xp: 60, coins: 40 }, go: 'sprint', needs: 'sprint' },
  { id: 'b_fight', text: 'Win a Title Fight', metric: 'fights_won', goal: 1, reward: { xp: 50, coins: 30 }, go: 'sprint', needs: 'fight' },
  { id: 'b_ontype', text: 'Hit the requested hook type 3 times in Sprints', metric: 'sprint_type_hits', goal: 3, reward: { xp: 35, coins: 20 }, go: 'sprint', needs: 'sprint' },
  { id: 'b_notes', text: 'Clear an editor\'s note on a draft', metric: 'notes_fixed', goal: 1, reward: { xp: 25, coins: 15 }, go: 'studio' },
  { id: 'b_plan', text: 'Plan an episode for a series', metric: 'series_plans', goal: 1, reward: { xp: 20, coins: 10 }, go: 'series', needs: 'series' },
  { id: 'b_episode', text: 'Finish a series episode', metric: 'series_eps', goal: 1, reward: { xp: 50, coins: 30 }, go: 'series', needs: 'series' },
  { id: 'b_gut5', text: 'Reach a 5-streak in Gut Check', metric: 'gut_run5', goal: 1, reward: { xp: 45, coins: 25 }, go: 'gut', needs: 'gut' },
  { id: 'b_engage', text: 'Leave a genuine comment on a real post', metric: 'engage', goal: 1, reward: { xp: 25, coins: 15 }, go: 'channels', real: true },
];

export const WEEKLY_POOL = [
  { id: 'w_pieces', text: 'Finish 5 pieces this week', metric: 'pieces_done', goal: 5, reward: { xp: 250, coins: 120, packs: 1 }, go: 'studio', shortform: true },
  { id: 'w_long', text: 'Finish one long piece this week (article or full video script)', metric: 'long_pieces_done', goal: 1, reward: { xp: 250, coins: 120, packs: 1 }, go: 'studio', longform: true },
  { id: 'w_revise', text: 'Clear 6 editor\'s notes on your long piece this week', metric: 'notes_fixed', goal: 6, reward: { xp: 180, coins: 90 }, go: 'studio', longform: true },
  { id: 'w_hooks', text: 'Write 25 hooks this week', metric: 'hooks', goal: 25, reward: { xp: 150, coins: 80 }, go: 'studio', shortform: true },
  { id: 'w_headlines', text: 'Try 8 headlines this week', metric: 'hooks', goal: 8, reward: { xp: 150, coins: 80 }, go: 'studio', longform: true },
  { id: 'w_gut', text: 'Call 30 Gut Checks correctly this week', metric: 'gut_correct', goal: 30, reward: { xp: 150, coins: 80 }, go: 'gut', needs: 'gut' },
  { id: 'w_teardowns', text: 'Tear down 5 real hits this week', metric: 'teardowns', goal: 5, reward: { xp: 180, coins: 90 }, go: 'teardown', needs: 'teardown' },
  { id: 'w_words', text: 'Write 2,000 words this week', metric: 'words', goal: 2000, reward: { xp: 200, coins: 100 }, go: 'studio' },
  { id: 'w_ship', text: 'Ship 3 pieces for real this week', metric: 'shipped', goal: 3, reward: { xp: 400, coins: 200, packs: 1, rare: 1 }, go: 'studio', real: true },
  { id: 'w_sprints', text: 'Finish 5 Hook Sprints this week', metric: 'sprints', goal: 5, reward: { xp: 200, coins: 100, packs: 1 }, go: 'sprint', needs: 'sprint' },
  { id: 'w_notes', text: 'Clear 10 editor\'s notes this week', metric: 'notes_fixed', goal: 10, reward: { xp: 180, coins: 90 }, go: 'studio', shortform: true },
  { id: 'w_episodes', text: 'Finish 3 series episodes this week', metric: 'series_eps', goal: 3, reward: { xp: 220, coins: 110, packs: 1 }, go: 'series', needs: 'series' },
  { id: 'w_days', text: 'Show up on 5 different days this week', metric: 'days_active', goal: 5, reward: { xp: 250, coins: 120, packs: 1 }, go: 'home' },
];

const tier = (id, name, metric, goals, blurb, coins = [10, 30, 80, 200, 500]) => goals.map((g, i) => ({
  id: `${id}_${i + 1}`, name: goals.length > 1 ? `${name} ${['I', 'II', 'III', 'IV', 'V'][i]}` : name, metric, goal: g, blurb: blurb.replace('{n}', g.toLocaleString('en-US')), coins: coins[i], group: id,
}));
export const ACHIEVEMENTS = [
  ...tier('hooksmith', 'Hooksmith', 'hooks', [10, 50, 200, 1000], 'Write {n} hooks'),
  ...tier('stier', 'S-Tier', 'hooks_s', [1, 10, 50], 'Land {n} S-rank hook(s)'),
  ...tier('finisher', 'Finisher', 'pieces_done', [1, 5, 25, 100], 'Finish {n} piece(s)'),
  ...tier('shipped', 'Shipped It', 'shipped', [1, 10, 50, 200], 'Ship {n} piece(s) on real platforms', [100, 200, 500, 1500]),
  ...tier('wordsmith', 'Wordsmith', 'words', [1000, 10000, 50000, 200000], 'Write {n} words in drafts'),
  ...tier('oracle', 'Oracle', 'gut_correct', [10, 100, 500], 'Call {n} Gut Checks correctly'),
  ...tier('hotstreak', 'Hot Streak', 'gut_streak_best', [5, 10, 20], 'Reach a {n}-streak in Gut Check'),
  ...tier('surgeon', 'Surgeon', 'teardowns', [1, 10, 50], 'Tear down {n} real hit(s)'),
  ...tier('xray', 'X-ray Vision', 'xrays', [1, 10, 40], 'X-ray {n} real essay(s) to see how they are built'),
  ...tier('outliner', 'Blueprint', 'outlines', [1, 10, 40], 'Outline {n} piece(s) before drafting'),
  ...tier('planner', 'On The Calendar', 'plans', [1, 5, 20], 'Give {n} finished piece(s) a posting day'),
  ...tier('ontime', 'Said It, Shipped It', 'plans_kept', [1, 5, 20], 'Ship {n} piece(s) on or before the day you picked'),
  ...tier('rehearse', 'Read-Through', 'rehearsals', [1, 10, 40], 'Rehearse {n} script(s) on the teleprompter'),
  ...tier('replier', 'Good Company', 'replies_b', [1, 10, 40, 150], 'Draft {n} reply(ies) graded B or better under real posts'),
  ...tier('bench', 'Field Notes', 'benches', [1, 10, 40], 'Set {n} hook(s) next to real posts on the same topic'),
  ...tier('receipts', 'Receipts', 'claims_checked', [3, 15, 60], 'Settle {n} claim(s) at the Source Desk: sourced, your own data, or flagged to read before posting'),
  ...tier('contender', 'Contender', 'fight_names', [1, 5, 15, 40], 'Out-title {n} different real creator(s) in a Title Fight'),
  ...tier('sweep', 'Clean Sweep', 'fight_sweeps', [1, 5, 20], 'Win every round of a Title Fight {n} time(s)'),
  ...tier('circuit', 'Lap Record', 'circuits', [1, 5, 20], 'Clear all three heats of a nightly Sprint circuit {n} time(s)'),
  ...tier('rungs', 'Ladder Climber', 'gut_rungs', [3, 15, 60], 'Reach {n} rung(s) on the nightly Gut Check ladder'),
  ...tier('surfer', 'Trend Surfer', 'trend_ideas', [1, 10, 50], 'Save {n} trend angle(s)'),
  ...tier('ideas', 'Idea Machine', 'ideas', [10, 50, 200], 'Capture {n} ideas'),
  ...tier('sets', 'Matched Set', 'set_trios', [1, 5, 10], 'Collect three formulas of the same move, {n} time(s)'),
  ...tier('fullsets', 'Full House', 'sets_full', [1, 3, 10], 'Complete {n} full set(s) of hook formulas'),
  ...tier('collector', 'Collector', 'cards_unique', [10, 40, 90, 140], 'Collect {n} different cards'),
  ...tier('packrat', 'Pack Rat', 'packs_opened', [5, 25, 100], 'Open {n} packs'),
  ...tier('streak', 'On Fire', 'streak_best', [3, 7, 30, 100, 365], 'Reach a {n}-day creation streak', [30, 80, 300, 1000, 5000]),
  ...tier('level', 'Climber', 'level', [5, 10, 20, 30], 'Reach level {n}'),
  ...tier('networker', 'Reply Guy (Affectionate)', 'engage', [10, 100, 500], 'Leave {n} genuine comments'),
  ...tier('multi', 'Omnichannel', 'platforms_used', [2, 4, 6], 'Finish pieces for {n} different platforms'),
  ...tier('shapes', 'Shape-Shifter', 'kinds_used', [3, 5], 'Finish pieces in {n} different formats'),
  ...tier('linked', 'Plugged In', 'links', [1, 3], 'Link {n} real account(s)'),
  ...tier('rival', 'Nemesis', 'rivals', [1, 5], 'Track {n} real rival(s)'),
  ...tier('fame', 'Real Ones', 'fame_gain', [10, 100, 1000, 10000, 100000], 'Gain {n} real followers since joining', [100, 300, 1000, 3000, 10000]),
  ...tier('views', 'Seen', 'best_views', [100, 1000, 10000, 100000, 1000000], 'Get one piece past {n} real views', [50, 150, 500, 1500, 5000]),
  ...tier('money', 'Paid', 'revenue_cents', [100, 10000, 100000, 1000000], 'Earn real money from content (tiers: $1 / $100 / $1K / $10K)', [100, 300, 1000, 5000]),
  ...tier('remixer', 'Remixer', 'remixes', [1, 10, 50], 'Remix {n} piece(s)'),
  ...tier('bounty', 'Bounty Hunter', 'bounties', [5, 25, 100], 'Complete {n} bounties'),
  ...tier('grind', 'Daily Grind', 'quests_daily', [3, 30, 100], 'Complete {n} daily quests'),
  ...tier('formula', 'Formula One', 'formulas_used', [3, 10, 25], 'Use {n} different formula cards'),
  ...tier('polish', 'Polisher', 'hook_improve', [5, 25, 100], 'Rewrite a hook up a grade {n} times'),
  ...tier('sprinter', 'Sprinter', 'sprints', [1, 10, 50, 200], 'Finish {n} Hook Sprint run(s)'),
  ...tier('sprintpb', 'Stopwatch', 'sprint_best', [405, 455, 490, 525], 'Score {n}+ in a single Hook Sprint', [30, 60, 140, 300]),
  ...tier('dare', 'Dared', 'dares_done', [1, 8, 30], "Beat {n} editor's dare(s) on drafts already graded A or S"),
  ...tier('headliner', 'Headliner', 'headliners', [1, 5, 15, 40], 'Win {n} Headliner(s): one prompt, one take, every lock'),
  ...tier('calledit', 'Called It', 'calls_won', [1, 5, 20], 'Win {n} Call Your Shot wager(s) in Sprint'),
  ...tier('redpen', 'Red Pen', 'redpen_fixed', [3, 20, 80], 'Fix {n} red-pen notes on a second pass'),
  ...tier('cleancopy', 'Clean Copy', 'clean_copies', [1, 5, 20], 'Take {n} draft(s) through a full second pass'),
  { id: 'sprint_ss', name: 'Double S', metric: 'sprint_ss_runs', goal: 1, blurb: 'Rank SS in a Hook Sprint', coins: 200, secret: true },
  ...tier('ontype', 'On Type', 'sprint_type_hits', [5, 25, 100], 'Hit the requested hook type {n} times in Sprints'),
  { id: 'sprint_clean', name: 'Clean Sheet', metric: 'sprint_perfect_type', goal: 1, blurb: 'Hit the requested hook type on all five rounds of one Sprint', coins: 80, secret: true },
  ...tier('editor', 'Line Editor', 'notes_fixed', [5, 25, 100, 400], 'Clear {n} editor\'s notes'),
  ...tier('showrunner', 'Showrunner', 'series_eps', [3, 10, 30], 'Finish {n} series episodes'),
  ...tier('longrun', 'Long Runner', 'series_best', [3, 5, 10], 'Take one series to {n} episodes'),
  ...tier('encore', 'Encore!', 'encores', [1, 7, 30], 'Clear the Encore board {n} time(s)'),
  ...tier('gauntlet', 'Gauntlet Runner', 'gauntlets', [1, 10], 'Finish {n} Sprint Gauntlet run(s)'),
  { id: 'highroller', name: 'High Roller', metric: 'stakes_won', goal: 5, blurb: 'Win 5 High Stakes Gut Checks', coins: 80, secret: true },
  ...tier('flow', 'In The Zone', 'flow_best', [12, 30], 'Reach a x{n} Flow chain'),
  { id: 'speedrun', name: 'Speedrun', metric: 'speedruns', goal: 1, blurb: 'Take a piece from spark to finished in under 6 minutes', coins: 80, secret: true },
  { id: 'perfection', name: 'Perfectionist', metric: 'rewrites_max', goal: 6, blurb: 'Rewrite the same hook 6 times', coins: 60, secret: true },
  { id: 'nightowl', name: 'Night Owl', metric: 'night_actions', goal: 1, blurb: 'Create something between midnight and 4am', coins: 40, secret: true },
  { id: 'earlybird', name: 'Early Bird', metric: 'dawn_actions', goal: 1, blurb: 'Create something between 5 and 7am', coins: 40, secret: true },
  { id: 'polyglot', name: 'Polyglot', metric: 'langs_used', goal: 2, blurb: 'Write hooks in two writing systems', coins: 60, secret: true },
  { id: 'marathon', name: 'Marathon', metric: 'longest_session_min', goal: 60, blurb: 'Stay in one creative session for 60 minutes', coins: 100, secret: true },
  { id: 'sweep', name: 'Clean Sweep', metric: 'chests', goal: 1, blurb: 'Complete all three daily quests and open the chest', coins: 60 },
  { id: 'trifecta', name: 'Trifecta', metric: 'all_s_pieces', goal: 1, blurb: 'Finish a piece with an S-grade craft score', coins: 150, secret: true },
];

export const THEMES = [
  { id: 'neon', name: 'Neon Night', price: 0, blurb: 'The default. Midnight studio.' },
  { id: 'paper', name: 'Paper', price: 300, blurb: 'Warm, bright, bookish.' },
  { id: 'terminal', name: 'Terminal', price: 400, blurb: 'Green phosphor. For builders.' },
  { id: 'vapor', name: 'Vapor', price: 400, blurb: 'Pink and teal, 1989 forever.' },
  { id: 'sakura', name: 'Sakura', price: 500, blurb: 'Soft pink, quiet focus.' },
  { id: 'gold', name: 'Gold Play Button', price: 1500, blurb: 'You know what you did.' },
];
export const SHOP = [
  { id: 'pack', name: 'Card Pack', price: 120, blurb: '3 cards for your platforms. At least one is always new to you until your binder is nearly full.' },
  { id: 'rarepack', name: 'Rare Pack', price: 320, blurb: '3 cards: one Rare or better guaranteed, and a real shot at Epic and Legendary.' },
  { id: 'freeze', name: 'Streak Freeze', price: 100, blurb: 'Protects your streak for one missed day. Hold up to 2.' },
  { id: 'reroll', name: 'Bounty Reroll', price: 20, blurb: 'Swap out the bounty board.' },
];

export const RARITY = { common: { w: 70, dust: 12, label: 'Common' }, rare: { w: 22, dust: 35, label: 'Rare' }, epic: { w: 7, dust: 90, label: 'Epic' }, legendary: { w: 1.2, dust: 250, label: 'Legendary' } };

export const WHY_TAGS = ['Specific number', 'Curiosity gap', 'Big name / authority', 'Controversy', 'Pure usefulness', 'Timely / newsy', 'Emotion / story', 'Simplicity', 'Bigger topic, not better wording', 'Luck / timing'];

export const PREFLIGHT = {
  post: ['I read it out loud once', 'The first line works without the rest', 'No typo in line one'],
  thread: ['Post #1 works alone', 'Every post earns the next one', 'Last post has a clear ask'],
  article: ['Headline promises one clear thing', 'First paragraph gets to the point', 'I cut at least one paragraph', 'Every figure checked against its source', 'Links checked'],
  video: ['First 30 seconds scripted word-for-word', 'Title + thumbnail make sense together at phone size', 'I know the one moment people will rewatch', 'Captions / chapters planned'],
  short: ['Hook lands in the first second', 'Captions on, safe zones clear', 'It loops or ends on the payoff'],
  carousel: ['Cover readable at thumbnail size', 'Every slide has one idea', 'Last slide tells them what to do'],
};

// What still stands between a finished script and a live post. Ticked by the creator, on their honor.
export const PRODUCTION = {
  post: ['Proofread out loud', 'Scheduled or posted'],
  thread: ['Each post fits the limit', 'Image or screenshot for post #1', 'Scheduled or posted'],
  article: ['Edit pass done (cut 10%)', 'Headline tested on one real person', 'Cover image chosen', 'Scheduled or published'],
  video: ['Shot list / B-roll list written', 'Recorded', 'Edited', 'Thumbnail made', 'Uploaded'],
  short: ['Filmed', 'Edited with captions', 'Cover frame picked', 'Uploaded'],
  carousel: ['Slides designed', 'Cover checked at thumbnail size', 'Uploaded'],
};
