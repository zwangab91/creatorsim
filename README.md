# CreatorSim

A creator-career game played on the **real** internet.

There is no simulated audience. You write real hooks, scripts and posts inside the game, publish them on real
platforms, paste the live link back, and level up on the numbers the platform actually reports. The game layer
(XP, quests, streaks, cards, chests, a sarcastic manager called Mo) exists to make the daily work of being a
creator feel like play, so that an hour in the game leaves you with finished, ready-to-post work.

```bash
npm start
```

Then open http://localhost:4173. Node 20+ and nothing else: no dependencies, no build step, no account.
Your save lives in `data/players/` on your machine.

## What is real and what is a game

| | Real | Game |
|---|---|---|
| Platforms | YouTube, TikTok, Bilibili, X, Threads, Bluesky, Substack, Medium, Instagram, RedNote | none are simulated |
| Your posts | Published by you, on your account, then verified by link | drafted, scored and packaged in the Studio |
| Followers, views, likes | Read from the platform where it allows it; typed in by you where it does not | never invented |
| Trends, hits, Gut Check pairs, Sprint prompts | Pulled live from public sources | the scoring, streaks and loot around them |
| Craft scores (hook, draft, package) | — | heuristics that check craft, clearly labelled as *not* a view prediction |

The game never posts for you and never asks for a password. "Ship" means: copy your work, publish it yourself,
paste the link. The game then checks that the post is live, that it is new, and that it is yours.

### What each platform lets the game read

| Platform | Post verified live | Post numbers | Follower count |
|---|---|---|---|
| YouTube | yes | views, likes (automatic) | automatic (YouTube's rounded figure) |
| Bluesky | yes | likes, replies, reposts (automatic) | automatic |
| Bilibili | yes | plays, likes, comments, shares (automatic) | automatic, by UID |
| Substack | yes | likes, comments, restacks (automatic) | you enter it |
| Medium | yes (via your feed) | you enter them | you enter it |
| X | yes (official embed) | you enter them | you enter it |
| TikTok | yes (official embed) | you enter them | you enter it |
| Threads, Instagram, RedNote | link saved on your honor | you enter them | you enter it |

Closed platforms pay a smaller "on your honor" reward until you log real numbers at the 24-hour check-in.

## How a session plays

1. **Mo's next move** on Home always points at one thing worth doing now.
2. **Studio**: every piece goes Hook → Draft → Package → Pre-flight → Ship. Each stage is scored, explained line
   by line, and can be rewritten for a better grade. The editor's notes quote the exact sentence that is costing
   you points; clearing a note pays. A graded hook can be set next to **real posts on the same topic**, with
   the numbers they earned. A draft that already grades well can ask for the **red pen**, which reads three
   times: claims and sources, then clarity, then structure and cuts. Long pieces start from an outline desk.
   The **Source Desk** pulls the checkable sentences out of a draft and searches real paper, reference and
   discussion indexes for each one. A note the author disagrees with can be **overruled** (three per draft).
3. **Ship or bank**: ship it for real (big loot, real numbers later), or bank it in the Vault and work the
   production board (film, edit, schedule) until it is live. A video script opens in a full-screen
   **teleprompter** and its beat markers become a shot list with spoken run times; any piece downloads as text.
4. **Between pieces**: Gut Check (which of two real posts did better? dealt so the wording can be read, with
   marked wildcards and a nightly ladder), Hook Sprint (five real trends, one hook each, against the clock, with
   a photo-finish retake when a rank is missed by a few points), **Title Fight** (five rounds against one real creator
   in your niche: their strongest recent titles, your wording on the same subject, one grader for both; it
   compares wording only and says nothing about who would win on the platform), Teardown (take a real hit apart and rebuild it for your niche), Scout (what people
   are searching for right now, plus a **Reply drill**: draft the reply you would leave under a real post), Series (plan a show, keep an episode run alive), Remix (re-cut a finished piece
   for another platform).
5. **Quests**: a tutorial chapter, craft chapters, real-world chapters (first ship, 100 true fans), three daily
   quests and a chest, a three-step Encore after the chest, endless bounties that heat up, weekly quests, trophies.
   When the dailies are done, **Tonight's Headliner** opens: one real prompt, one take, five locks.
6. **Come back tomorrow**: streaks, the 24-hour stats check-in on everything you shipped, rivals (real accounts
   you track), and a fresh board.

New tools unlock as you level: Gut Check and Cards (2), Scout and Sprint (3), Teardown (4), Shop and Remix (5),
Series and Rivals (6), High Stakes (7), Sprint Gauntlet (8, or an A-rank Sprint), Analytics (9), Call Your Shot
(10, a wager on your own Sprint rank), Double Encore (12).

The real posts you practise on match the medium you make. Video essayists get long-form YouTube, newsletter
writers get Substack and Medium, short-text posters (X, Threads, Bluesky) get Bluesky posts from accounts in
their niche, and short-video creators (TikTok, Reels) get YouTube Shorts from their niche's channels, since
Shorts is the one short-video feed that can be read without a login.

Chinese-language creators get Chinese scoring rules, Bilibili trends and their own card set (pick 中文 at start).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4173` | HTTP port |
| `CREATORSIM_DATA` | `./data` | where saves and the session log live |
| `YOUTUBE_API_KEY` | unset | optional; adds exact subscriber and comment counts |
| `CREATORSIM_UA` | generic | User-Agent for public reads |
| `CREATORSIM_DEV` | unset | `1` enables a local-only route for granting XP while testing |

### Hosting a private copy

The server runs anywhere Node 20+ runs (`npm start`, port from `PORT`). Two settings make a hosted copy usable:

- `CREATORSIM_KEY`: when set, the server answers only to a browser that opened `https://your-host/?key=<the key>`
  once; that visit leaves a cookie. Everyone else gets a "private preview" page, for pages and API alike.
- `CREATORSIM_RESTORE=1`: for hosts that lose their disk when they sleep. The browser keeps a copy of its own save
  and hands it back if the server no longer has it. The server never overwrites a save it still has.

## Tests

```bash
npm test
```

Unit tests for the engine, scoring, content and URL parsing. They need no network.

```bash
npm run test:live
```

Calls every real platform adapter once and prints what each one returned. Needs network; a rate-limited platform
shows as RETRY, a closed one as MANUAL.

## Layout

```
server/index.js          HTTP server, routes, per-player saves
server/engine/           the game as a pure reducer: act(state, action) -> events
server/engine/scoring.js hook, draft, package and teardown scoring (English and Chinese)
server/content/          platforms, quests, cards, Mo's lines
server/world/            adapters for the real platforms and live trend sources
public/                  the client (vanilla JS, no build)
tools/pb                 text-mode browser harness used for playtesting
test/                    unit tests and the live adapter check
```

## Playtest harness

`tools/pb` drives the game in a real headless browser from the shell and prints each screen as text, so a
scripted or AI playtester can play exactly what a person sees.

```bash
tools/pb start http://localhost:4173 --name me
```

```bash
tools/pb help
```

Set `PB_WPM=40` to make typing take as long as it would for a person (Chinese text is paced by `PB_CJK_CPM`,
default 50 characters a minute). Session lengths are recorded by the game itself in
`data/sessions.jsonl` and at `/api/admin/sessions`.

## Playtests

The game is tuned by persona playtests. Each tester is an AI agent given one person to be (a tired evening
video essayist, a lunch-break 小红书 beauty creator, a careful long-form science writer, a short-form gaming
clipper, a developer who posts threads), a fresh save on an isolated copy of the build, and the harness above.
Testers are told to quit when that person honestly would and are never told a target length. They cannot
publish to real platforms, so the ship-and-verify half of the game is not exercised by them; it is covered by
the adapter tests and by hand.

How long a sitting lasted is taken from the game's own session log, not from the tester's report:

- **minutes**: wall clock from the first action to the last.
- **active minutes**: minutes in which the player acted or typed.
- **typing minutes**: time the harness spent typing at 40 words a minute (50 Chinese characters a minute).

Reading a screen costs an AI tester nothing and thinking costs it whatever its own latency is, so these numbers
are not a human's. Round 1 typed instantly, which made the clock meaningless; from Round 2 on, typing is paced
and the clock is a floor on how long the same sitting would take a person.

### Round 1 (instant typing)

| Tester | Game clock | Actions | Level reached | Why they stopped |
| --- | --- | --- | --- | --- |
| Priya, long-form science | 6.1 min | 32 | 4 | The only next step was a second full essay |
| Lin, 小红书 beauty (Chinese) | 6.6 min | 49 | 5 | Every near reward was spent; Chinese text was counted in "words" |
| Devon, developer threads | 7.6 min | 63 | 6 | Ran out of rewarded goals that did not need real posting |
| Maya, finance video essays | 7.9 min | 59 | 6 | Dailies done; the level-6 unlock was an empty table |
| Jake, gaming shorts | 11.9 min | 103 | 7 | Gut Check kept serving politics posts instead of gaming |

Nobody reached 30 minutes on the game clock. What changed because of it: a second and third daily board after
the first chest, Gut Check and Teardown fed from the player's own niche (same-channel pairs, with post ages),
editor's notes that quote the weak lines of a draft and pay for each one fixed, a scorer that explains every
meter and reads Chinese, long-form goals for long-form writers, a streak ladder, and a channel audit.

### Round 2 (paced typing)

| Tester | Game clock | Active minutes | Typing minutes | Actions | Level | How it ended |
| --- | --- | --- | --- | --- | --- | --- |
| Devon, developer threads | 23.8 min | 24 | 17.5 | 57 | 5 | Logged off: every number he could push had topped out |
| Lin, 小红书 beauty (Chinese) | 36.6 min | 37 | 27.5 | 87 | 7 | Logged off satisfied |
| Priya, long-form science | 41.1 min | 41 | 35.4 | 29 | 5 | Logged off satisfied, with nothing left she wanted to do |
| Jake, gaming shorts | 41.9 min | 42 | 26.7 | 208 | 9 | Logged off; by his own estimate the real person might have quit near minute 27 |
| Maya, finance video essays | still open | 44 | 33.5 | 90 | 7 | The tester was cut off by a usage limit while still playing; no log-off, no report |

Three of five logged off after more than 30 minutes, one was still playing at 44 active minutes when the tester
itself was stopped, and one quit at 23.8. What changed because of it: a second-pass "red pen" that reads a
finished draft like an editor (unsourced figures, the paragraph to cut, hedges, jargon) and pays per note
fixed; Tonight's Headliner, a one-take boss round that opens when the dailies are done; Call Your Shot, a wager
on your own Sprint rank; stock phrases that wear out when reused; rivals described by the move their titles
make instead of a letter grade; Bluesky posts as the playground for short-text creators; quieter rewards; and
fixes for several ways the scorer could be gamed.

### Round 3 (paced typing, a different tester model)

The Round 3 testers ran on a different model than the Round 2 testers (the first one had hit a usage limit), so
the two rounds are not a like-for-like comparison.

| Tester | Game clock | Active minutes | Typing minutes | Actions | Level | How it ended |
| --- | --- | --- | --- | --- | --- | --- |
| Devon, developer threads | 24.2 min | 24 | 20.6 | 69 | 6 | Logged off: "the grader rewards number-stuffing, so the score stopped meaning anything" |
| Priya, long-form science | 25.5 min | 26 | 21.7 | 27 | 4 | Stopped: the headline grader kept asking for alarm, and the second-pass editor found one note. Her log-off click did not land, so the session stayed open |
| Jake, gaming shorts | 31.9 min | 32 | 24.7 | 112 | 7 | Logged off angry: three paid Headliner retakes, each one lock short |
| Maya, finance video essays | 34 min | 34 | 27.4 | 84 | 7 | Stopped satisfied, with nothing left that did not mean filming. She closed the browser before the log-off landed, so the session stayed open |
| Lin, 小红书 beauty (Chinese) | 40.9 min | 41 | 35.2 | 81 | 7 | Logged off: lunch was over, and the Chinese long-script feedback had read as nonsense |

Three of five passed 30 minutes; two quit at about 25. Between 77% and 86% of every sitting was paced typing.
What changed because of it:

- **The grader.** Figures past the second earn nothing and cost clarity, so a line cannot be pushed to S by
  stacking numbers. In a Sprint, where every figure is invented against a clock, figures count half. Notes no
  longer ask for what a line already has. A held-back referent is recognised as a curiosity gap, including the
  game's own example lines. Article headlines are judged on "why it matters" instead of stakes, so an honest
  science headline can grade A without sounding alarmed.
- **The red pen** reads deeper: unnamed authorities ("studies show"), percentages with no absolute numbers,
  absolute claims, paragraphs that open on a bare "This". Honest uncertainty is no longer flagged as hedging.
- **Tonight's Headliner** keeps one prompt and one set of locks for the night and shows them before a retake;
  a take that misses by a single lock makes the next one free; the "no digits" lock is gone because it argued
  with the grader; feedback is written from the locks that held. A Sprint at rank B opens it, as well as the dailies.
- **Focus mode** for people who found the rewards loud: levels, banked pieces and loot become one line each.
- **Posting days.** A finished piece gets a date, a place on a Home calendar, and a bonus for shipping on time.
  A read-through on the teleprompter counts as production work. An outline desk gives long pieces five lines
  to stand on before the first paragraph.
- **Chinese.** Live hits were empty in Teardown for Chinese players (a missing language argument); 字 counts
  disagreed between the meter, the quests and the totals; Sprint moves now have Chinese instructions and examples.
- **Voice lines.** A person in the writer's life, a consequence ("so loud my roommate called 911") and a scene
  now carry stakes and specificity without a digit, so a figure-free line can grade A. Sprint rank thresholds
  dropped 20 points to match what the drill grader pays.
- **The red pen reads in three passes** (claims and sources, then clarity, then structure and cuts), so a second
  and third read of the same essay finds different things.
- **Reply drill** in Scout: write the reply you would leave under a real post. It is graded on whether it adds
  anything (a figure of your own, first-hand experience, a caveat, a question that moves it on), whether it is
  about the post, and tone. Praise alone and self-promotion fail. Posting it is the player's job; logging that
  they did feeds the existing honest comment log.
- **Real posts on your topic.** After a hook is graded, one button searches public sources for posts whose
  titles share its subject and shows them with the numbers they really earned (Hacker News title search and the
  niche's own pools in English, Bilibili search in Chinese).
- The session clock now stops when Log off is pressed, not when the reason has been typed, so the saved length
  matches the header. That makes later rounds read a minute or two shorter than earlier ones for the same sitting.

### Round 4 (paced typing, same tester model as Round 3, shorter clock)

Same five people, same tester model as Round 3, on the build that had the Round 3 fixes plus the Reply drill and
real posts on a topic. The clock now stops when Log off is pressed, so these read a minute or two shorter than
Round 3 would for the same sitting.

| Tester | Game clock | Active minutes | Typing minutes | Actions | Level | How it ended |
| --- | --- | --- | --- | --- | --- | --- |
| Jake, gaming shorts | 16.0 min | 17 | 12.2 | 93 | 6 | Logged off: won the Headliner, then "Gut Check turned into coin flips and everything left is writing scripts" |
| Devon, developer threads | 21.5 min | 22 | 19.0 | 67 | 5 | Logged off with a thread he would post: "stopped trusting the score once it gave my best line a C and credited me for words I used to say something was missing" |
| Maya, finance video essays | 26.6 min | 27 | 22.9 | 77 | 7 | Logged off satisfied at Sprint rank S: tired, and "the hook notes started repeating" |
| Lin, 小红书 beauty (Chinese) | 29.2 min | 27 | 21.7 | 69 | 6 | Logged off: lunch over, dailies and chest collected, second Sprint missed S after real prices were halved as "invented" |
| Priya, long-form science | 29.8 min | 31 | 27.3 | 30 | 4 | Logged off: essay banked, next one outlined, "I need to check my sources before drafting it" and nothing else was aimed at a writer |

Nobody passed 30 minutes on the game clock. Two were within a minute of it and two were well short, and Jake fell
from 31.9 to 16.0 between rounds on a build that had only added things, which says how much one tester's sitting
moves from run to run. What changed because of it:

- **The grader shows its work.** Every meter on every line now quotes the words that drove it. The promise
  meter matches stems, irregular verbs, synonyms and paraphrase instead of literal words. A negated word earns
  nothing in a Teardown ("no number, no promise" is credit for spotting an absence, not for the words). A
  punchline that turns on its last clause, and a loss the writer owns ("half my prompts break"), register as
  curiosity and stakes. Lower-case game titles count as names. The same tip is reworded the second time and
  dropped the third.
- **The author can overrule the grader.** One meter per five Sprint rounds, and three editor's notes per draft,
  can be struck; the line or draft is read again without them and the overruled read stays on file. Format
  limits cannot be overruled.
- **Sprint.** In a drill the first figure counts in full and extra ones neither help nor hurt (the old rule halved
  them, which punished real prices on moves that ask for a number). A run that ends within 15 points of the next
  rank gets a **photo finish**: one free retake of its weakest round, better take stands. A nightly three-heat
  circuit and a ghost of the best run give a second and third run a reason.
- **Gut Check is dealt to be read.** Every pair is graded by the Lab before it is dealt. About three rounds in
  four are ones where the stronger wording really won, widest gap first; the rest are marked wildcards after the
  reveal and never break a streak. A 10-coin hint names the meter where the two lines differ most. A nightly
  ladder pays for right calls in any order. Newsletter writers are dealt newsletters first.
- **Source Desk.** On any saved draft, one button pulls the sentences a careful reader would check and searches
  real indexes for each (OpenAlex and Crossref for papers, Wikipedia, Hacker News). The writer attaches a result,
  marks the number as their own, or puts the sentence on a read-before-posting list that comes back at
  pre-flight. Matching is on shared words, and the desk says so.
- **Loot with a point.** Formula cards form sets (a trio and a full set per hook move, each paying out), and a
  card counter in the Shop sells three missing cards a day, chosen to finish the nearest set. Early levels hand
  out fewer packs. The Encore is three short asks shown one at a time, each with its own prize.
- **Quieter.** Focus mode is one line per action, hides loot prompts and keeps "Next up" on the work. Mo does
  not interrupt someone sitting in a text field and does not announce a Headliner that is already won.
- **Fixes.** The hook on file follows a rewritten first line; a Chinese card no longer drops for an English
  player; every level has its own title; High Stakes moved to level 7 and Analytics to 9.
