// Per-niche seeds for the radar. Pure data, no network.
//
// Everything in here was checked live on 2026-12-11 with the same honest client the game uses; seeds that did not
// answer (403 / 404 / not JSON / dormant for a year) were dropped rather than worked around.

export const NICHES = ['tech', 'ai', 'gaming', 'education', 'science', 'business', 'finance', 'fitness', 'food', 'lifestyle', 'beauty', 'travel', 'music', 'art', 'comedy', 'writing', 'parenting', 'general'];

/** Well-known YouTube channels per niche (handles; channel ids live in youtube-seed.js so no page fetch is needed). */
export const NICHE_CHANNELS = {
  tech: ['mkbhd', 'LinusTechTips', 'Fireship', 'Mrwhosetheboss', 'Dave2D', 'JerryRigEverything', 'unboxtherapy'],
  ai: ['TwoMinutePapers', 'AIExplained-official', 'matthew_berman', '3blue1brown', 'mreflow', 'bycloudAI', 'Computerphile'],
  gaming: ['videogamedunkey', 'jacksepticeye', 'gameranxTV', 'Markiplier', 'IGN', 'gamespot', 'DanTDM', 'SkillUp', 'LazarBeam'],
  education: ['TEDEd', 'crashcourse', 'CGPGrey', 'TomScottGo', 'Wendoverproductions', 'Vsauce', 'RealLifeLore', 'khanacademy'],
  science: ['veritasium', 'kurzgesagt', 'smartereveryday', 'SciShow', 'SteveMould', 'NileRed', 'pbsspacetime', 'numberphile', 'minutephysics', 'SabineHossenfelder'],
  business: ['aliabdaal', 'AlexHormozi', 'ycombinator', 'GaryVee', 'ColinandSamir', 'starterstory', 'CodieSanchezCT'],
  finance: ['GrahamStephan', 'humphrey', 'AndreiJikh', 'ThePlainBagel', 'BenFelixCSI', 'marktilbury', 'HowMoneyWorks', 'PBoyle', 'thefinancialdiet'],
  fitness: ['JeffNippard', 'athleanx', 'blogilates', 'ChloeTing', 'JeremyEthier', 'MadFit', 'RenaissancePeriodization', 'WillTennyson', 'growingannanas'],
  food: ['JoshuaWeissman', 'bingingwithbabish', 'NickDiGiovanni', 'EthanChlebowski', 'TastingHistory', 'SortedFood', 'JKenjiLopezAlt', 'foodwishes', 'aragusea', 'mythicalkitchen', 'PreppyKitchen', 'Maangchi'],
  lifestyle: ['mattdavella', 'PickUpLimes', 'NathanielDrew', 'emmachamberlain', 'Lavendaire', 'imjennim', 'MuchelleB', 'TheMinimalists', 'struthless', 'AmandaRachLee'],
  beauty: ['NikkieTutorials', 'Hyram', 'jamescharles', 'MichellePhan', 'HudaBeauty', 'jackieaina', 'RobertWelsh', 'RawBeautyKristi', 'lisaeldridge', 'DrDrayzday', 'AlexandraAnele'],
  travel: ['KaraandNate', 'yestheory', 'drewbinsky', 'MarkWiens', 'woltersworld', 'LostLeBlanc', 'EvaZuBeck', 'itchyboots', 'TheBucketListFamily', 'samuelandaudrey', 'FearlessandFar'],
  music: ['AdamNeely', 'RickBeato', 'Davie504', 'andrewhuang', 'DavidBennettPiano', '12tone', 'CharlesCornellStudios', 'PaulDavids', 'NahreSol', 'RobScallon', 'MarySpender', 'twosetviolin'],
  art: ['ProkoTV', 'Drawfee', 'samdoesarts', 'Jazza', 'SarahRenaeClark', 'marcobucci', 'TenHundred', 'MoriahElizabeth', 'LavenderTowne', 'rossdraws'],
  comedy: ['KeyAndPeele', 'ryangeorge', 'CalebCity', 'SaturdayNightLive', 'StevenHe', 'danielthrasher', 'JulieNolke', 'foilarmsandhog', 'VivaLaDirtLeague', 'DryBarComedy', 'smosh', 'TeamCoco', 'dropout'],
  writing: ['AbbieEmmons', 'HelloFutureMe', 'JennaMoreci', 'ShaelinWrites', 'Bookfox', 'QuotidianWriter', 'thecloserlook', 'OverlySarcasticProductions'],
  parenting: ['WhatsUpMoms', 'EmmaHubbard', 'DadHowDoI', 'jordanpage', 'TheDadLab', 'HowToDad', 'LaGuardiaCross', 'LiveOnPurposeTV', 'HapaFamily'],
  general: ['MrBeast', 'MarkRober', 'veritasium', 'mkbhd', 'DudePerfect', 'ryan', 'airrack', 'TED', 'ZachKing'],
};

// ---------------- long-form: Substack publications ----------------
// h = the publication's host (subdomain, or the custom domain its archive JSON is served from). Each answered both
// /api/v1/archive?sort=new and ?sort=top and its feed title is the name shown here.
const P = (h, name) => ({ h, name });
const PUB = {
  acx: P('www.astralcodexten.com', 'Astral Codex Ten'),
  exphist: P('www.experimental-history.com', 'Experimental History'),
  yle: P('yourlocalepidemiologist', 'Your Local Epidemiologist'),
  topol: P('erictopol', 'Ground Truths'),
  intrinsic: P('www.theintrinsicperspective.com', 'The Intrinsic Perspective'),
  bynumbers: P('www.sustainabilitybynumbers.com', 'By the Numbers'),
  asimov: P('www.asimov.press', 'Asimov Press'),
  construction: P('www.construction-physics.com', 'Construction Physics'),
  climatebrink: P('www.theclimatebrink.com', 'The Climate Brink'),
  wip: P('www.worksinprogress.news', 'The Works in Progress Newsletter'),
  dynomight: P('dynomight', 'Dynomight'),
  saunders: P('georgesaunders', 'Story Club with George Saunders'),
  countercraft: P('countercraft', 'Counter Craft'),
  kleon: P('austinkleon', 'Austin Kleon'),
  crafttalk: P('1000wordsofsummer', 'Craft Talk'),
  currey: P('masoncurrey', 'Subtle Maneuvers'),
  onsubstack: P('on', 'On Substack'),
  bookdeal: P('courtneymaum', 'Before and After the Book Deal'),
  honestbroker: P('www.honest-broker.com', 'The Honest Broker'),
  poetry: P('poetryunbound', 'Poetry Unbound'),
  sweater: P('blgtylr', 'Sweater Weather'),
  palahniuk: P('chuckpalahniuk', "Chuck Palahniuk's Plot Spoiler"),
  biblioracle: P('biblioracle', 'The Biblioracle Recommends'),
  lenny: P('www.lennysnewsletter.com', "Lenny's Newsletter"),
  notboring: P('www.notboring.co', 'Not Boring'),
  verna: P('www.elenaverna.com', "Elena's Growth Scoop"),
  satpost: P('www.readtrung.com', 'SatPost by Trung Phan'),
  achen: P('andrewchen', '@andrewchen'),
  productgrowth: P('www.news.aakashg.com', 'Product Growth'),
  expview: P('www.exponentialview.co', 'Exponential View'),
  kyla: P('kyla', "Kyla's Newsletter"),
  noahpinion: P('www.noahpinion.blog', 'Noahpinion'),
  netinterest: P('www.netinterest.co', 'Net Interest'),
  doomberg: P('newsletter.doomberg.com', 'Doomberg'),
  apricitas: P('www.apricitas.io', 'Apricitas Economics'),
  overshoot: P('theovershoot.co', 'The Overshoot'),
  conks: P('www.conks.plumbing', 'Conks'),
  pragmatic: P('newsletter.pragmaticengineer.com', 'The Pragmatic Engineer'),
  simonw: P('simonw', "Simon Willison's Newsletter"),
  bytebytego: P('blog.bytebytego.com', 'ByteByteGo Newsletter'),
  bigtech: P('www.bigtechnology.com', 'Big Technology'),
  tidyfirst: P('newsletter.kentbeck.com', 'Software Design: Tidy First?'),
  sysdesign: P('newsletter.systemdesign.one', 'The System Design Newsletter'),
  refactoring: P('refactoring.fm', 'Refactoring'),
  oneuseful: P('www.oneusefulthing.org', 'One Useful Thing'),
  marcus: P('garymarcus', 'Marcus on AI'),
  interconnects: P('www.interconnects.ai', 'Interconnects'),
  importai: P('importai', 'Import AI'),
  understandingai: P('www.understandingai.org', 'Understanding AI'),
  aheadofai: P('magazine.sebastianraschka.com', 'Ahead of AI'),
  algbridge: P('www.thealgorithmicbridge.com', 'The Algorithmic Bridge'),
  zvi: P('thezvi', "Don't Worry About the Vase"),
  normaltech: P('www.normaltech.ai', 'AI as Normal Technology'),
  wexler: P('nataliewexler', 'Minding the Gap'),
  afterbabel: P('www.afterbabel.com', 'After Babel'),
  mathworlds: P('danmeyer', 'Mathworlds'),
  rhetorica: P('marcwatkins', 'Rhetorica'),
  play: P('petergray', 'Play Makes Us Human'),
  vittles: P('www.vittlesmagazine.com', 'Vittles'),
  lebovitz: P('davidlebovitz', 'David Lebovitz Newsletter'),
  smitten: P('smittenkitchen', 'The Smitten Kitchen Digest'),
  salad: P('emilyrnunn', 'The Department of Salad'),
  kitchenprojects: P('kitchenprojects', 'Kitchen Projects'),
  reichl: P('ruthreichl', 'La Briffe'),
  dals: P('dinneralovestory', 'Dinner: A Love Story'),
  ottolenghi: P('ottolenghi', 'Ottolenghi'),
  whattocook: P('whattocook', "What To Cook When You Don't Feel Like Cooking"),
  foodisstupid: P('foodisstupid', 'Food is Stupid'),
  culturestudy: P('annehelen', 'Culture Study'),
  maybebaby: P('haleynahman', 'Maybe Baby'),
  bigsalad: P('joannagoddard', 'Big Salad'),
  noticing: P('robwalker', 'The Art of Noticing'),
  oldster: P('oldster', 'Oldster Magazine'),
  isolation: P('theisolationjournals', 'The Isolation Journals'),
  feedme: P('www.readfeedme.com', 'Feed Me'),
  outofblue: P('mariandrew', 'Out of the Blue'),
  spyplane: P('www.blackbirdspyplane.com', 'Blackbird Spyplane'),
  nowwhat: P('melindawmoyer', 'Now What'),
  technosapiens: P('technosapiens', 'Techno Sapiens'),
  fatherhood: P('www.thenewfatherhood.org', 'The New Fatherhood'),
  burnttoast: P('virginiasolesmith', 'Burnt Toast'),
  parentingtranslator: P('parentingtranslator', 'Parenting Translator'),
  gamefile: P('www.gamefile.news', 'Game File'),
  gamediscover: P('newsletter.gamediscover.co', 'GameDiscoverCo'),
  pushtotalk: P('www.pushtotalk.gg', 'Push to Talk'),
  flowstate: P('www.flowstate.fm', 'Flow State'),
  animation: P('animationobsessive', 'Animation Obsessive'),
  botharetrue: P('botharetrue', 'Both Are True'),
  brightspots: P('chrisduffy', 'Bright Spots'),
  brentmichael: P('www.brentandmichaelaregoingplaces.com', 'Brent and Michael Are Going Places'),
  arnade: P('walkingtheworld', 'Chris Arnade Walks the World'),
  twopct: P('www.twopct.com', 'Two Percent with Michael Easter'),
  halfmarathoner: P('www.thehalfmarathoner.com', 'The Half Marathoner'),
  magness: P('www.stevemagness.org', 'Steve Magness'),
  fleshworld: P('jessicadefino', 'Flesh World by Jessica DeFino'),
  fivethings: P('5thingsyoushouldbuy', '5 Things You Should Buy'),
};

/** Public Substack publications per niche. Niches where long-form is the main format list more of them. */
export const SUBSTACK_PUBS = {
  science: [PUB.acx, PUB.exphist, PUB.yle, PUB.topol, PUB.intrinsic, PUB.bynumbers, PUB.asimov, PUB.construction, PUB.climatebrink, PUB.wip],
  writing: [PUB.saunders, PUB.countercraft, PUB.kleon, PUB.crafttalk, PUB.currey, PUB.onsubstack, PUB.bookdeal, PUB.honestbroker, PUB.poetry, PUB.sweater, PUB.palahniuk, PUB.biblioracle],
  business: [PUB.lenny, PUB.notboring, PUB.verna, PUB.satpost, PUB.achen, PUB.productgrowth, PUB.expview],
  finance: [PUB.kyla, PUB.noahpinion, PUB.netinterest, PUB.doomberg, PUB.apricitas, PUB.overshoot, PUB.conks],
  tech: [PUB.pragmatic, PUB.simonw, PUB.bytebytego, PUB.bigtech, PUB.tidyfirst, PUB.sysdesign, PUB.refactoring],
  ai: [PUB.oneuseful, PUB.marcus, PUB.interconnects, PUB.importai, PUB.understandingai, PUB.aheadofai, PUB.algbridge, PUB.zvi, PUB.normaltech],
  education: [PUB.wexler, PUB.afterbabel, PUB.mathworlds, PUB.rhetorica, PUB.play, PUB.intrinsic],
  food: [PUB.vittles, PUB.lebovitz, PUB.smitten, PUB.salad, PUB.kitchenprojects, PUB.reichl, PUB.dals, PUB.ottolenghi, PUB.whattocook],
  lifestyle: [PUB.culturestudy, PUB.maybebaby, PUB.bigsalad, PUB.noticing, PUB.oldster, PUB.isolation, PUB.feedme, PUB.outofblue],
  parenting: [PUB.nowwhat, PUB.technosapiens, PUB.fatherhood, PUB.burnttoast, PUB.parentingtranslator, PUB.afterbabel, PUB.play],
  gaming: [PUB.gamefile, PUB.gamediscover, PUB.pushtotalk],
  music: [PUB.honestbroker, PUB.flowstate],
  art: [PUB.animation, PUB.kleon],
  comedy: [PUB.botharetrue, PUB.brightspots, PUB.foodisstupid],
  travel: [PUB.brentmichael, PUB.arnade],
  fitness: [PUB.twopct, PUB.halfmarathoner, PUB.magness],
  beauty: [PUB.fleshworld, PUB.fivethings, PUB.spyplane],
  general: [PUB.acx, PUB.exphist, PUB.honestbroker, PUB.noahpinion, PUB.lenny, PUB.onsubstack, PUB.culturestudy, PUB.oneuseful],
};

/** Share of the radar that should be long-form (0..1). Writers and science communicators live on essays. */
export const LONGFORM_SHARE = {
  writing: 0.5, science: 0.4, finance: 0.35, business: 0.35, ai: 0.3, tech: 0.25, education: 0.3, parenting: 0.3,
  food: 0.25, lifestyle: 0.3, general: 0.2, gaming: 0.1, music: 0.1, art: 0.1, comedy: 0.1, travel: 0.12, fitness: 0.15, beauty: 0.12,
};

/**
 * Medium: titles only (claps and reads are not public). pub = a curated publication feed, tag = the niche tag feed.
 * Medium answers 429 after a couple of dozen quick requests, so the radar reads at most two feeds per niche and
 * keeps them for hours.
 */
export const MEDIUM_FEEDS = {
  writing: { pub: 'the-brave-writer', tag: 'writing' },
  science: { pub: 'predict', pub2: 'cantors-paradise', tag: 'science' },
  tech: { pub: 'javascript-in-plain-english', tag: 'technology' },
  ai: { pub: 'towards-artificial-intelligence', pub2: 'generative-ai', tag: 'artificial-intelligence' },
  business: { pub: 'entrepreneur-s-handbook', pub2: 'better-marketing', tag: 'entrepreneurship' },
  finance: { pub: 'the-investors-handbook', tag: 'personal-finance' },
  education: { pub: 'age-of-awareness', tag: 'education' },
  lifestyle: { pub: 'personal-growth', pub2: 'mind-cafe', tag: 'lifestyle' },
  parenting: { pub: 'a-parent-is-born', tag: 'parenting' },
  fitness: { pub: 'in-fitness-and-in-health', tag: 'fitness' },
  food: { pub: 'tastyble', tag: 'food' },
  comedy: { pub: 'the-haven', tag: 'humor' },
  travel: { tag: 'travel' },
  music: { tag: 'music' },
  art: { tag: 'art' },
  gaming: { tag: 'gaming' },
  beauty: { tag: 'beauty' },
  general: { pub: 'personal-growth', tag: 'creativity' },
};

/** Hacker News is a tech crowd: only tech / ai / business get it, and science only through science queries. */
export const HN_QUERIES = {
  tech: [''], // '' = the front page / the week's top stories
  ai: ['AI', 'LLM'],
  business: ['startup', 'founder'],
  science: ['physics', 'biology', 'astronomy'],
};
export const HN_LABEL = { tech: 'top stories', ai: 'AI stories', business: 'startup stories', science: 'science stories' };

/** DEV Community tags — same rule as Hacker News. '' = all of DEV. */
export const DEVTO_TAGS = {
  tech: ['', 'webdev'],
  ai: ['ai', 'machinelearning'],
  business: ['startup', 'career'],
  science: ['science'],
};

/** One public Mastodon hashtag timeline per niche (mastodon.social). */
export const MASTODON_TAGS = {
  tech: 'technology', ai: 'ai', gaming: 'gaming', education: 'education', science: 'science', business: 'startup',
  finance: 'investing', fitness: 'fitness', food: 'cooking', lifestyle: 'minimalism', beauty: 'skincare', travel: 'travel',
  music: 'music', art: 'mastoart', comedy: 'humor', writing: 'writing', parenting: 'parenting',
};

// ---------------- Chinese (mainland) radar: Bilibili ----------------

/**
 * Category rankings that are LIVE today (median upload age 2–4 days when checked). Bilibili reorganised its
 * categories in 2025: the old ids (155 时尚, 160 生活, 211 美食, 188 科技, 36 知识, 4 游戏, 3 音乐, 234 运动…)
 * still answer but serve a list frozen in April 2025, and several new ids (人工智能 1011, 健身 1017, vlog 1029,
 * 旅游出行 1022, 亲子 1025, 绘画 1006…) are frozen too — those niches are covered by keyword search instead.
 */
export const BILI_RANK_IDS = {
  game: 1008, tech: 1012, food: 1020, knowledge: 1010, fashion: 1014, music: 1003, sports: 1018, animals: 1024,
  entertainment: 1002, animation: 1005, kichiku: 1007, film: 1001, dance: 1004, car: 1013,
};

const R = BILI_RANK_IDS;
/**
 * rank: live category rankings to read · cats: sub/main category names that count as on-niche ·
 * kw: title keywords that count as on-niche · search: keywords for Bilibili's public search · label: shown to the player.
 */
export const BILI_NICHE = {
  tech: { label: '科技数码', rank: [R.tech], cats: /数码|电脑|手机|平板|摄影摄像|科技|软件|计算机|极客|科工|智能家居|家电/, kw: /手机|电脑|显卡|芯片|数码|评测|测评|开箱|笔记本|平板|iPhone|华为|小米|苹果|安卓|处理器|CPU|GPU|相机|耳机|键盘|显示器|科技|装机|固态|路由器/i, search: ['数码评测', '手机测评', '电脑装机', '科技'] },
  ai: { label: 'AI', rank: [R.tech, R.knowledge], cats: /人工智能|^AI/, kw: /(?<![a-z])AI(?![a-z])|人工智能|大模型|GPT|机器人|智能体|Agent|深度学习|机器学习|神经网络|AIGC|DeepSeek|豆包|Claude|Gemini|Sora|提示词|算力/i, search: ['AI', '人工智能', '大模型', 'AI工具'] },
  gaming: { label: '游戏', rank: [R.game], cats: /游戏|电竞|电子竞技/, kw: /游戏|实况|攻略|通关|速通|原神|崩坏|王者|英雄联盟|LOL|我的世界|Steam|主机|手游|网游|单机|电竞|黑神话|塞尔达|GTA|鸣潮|DLC|玩家|开服|新赛季/i, search: ['游戏实况', '单机游戏', '游戏攻略', '独立游戏'] },
  education: { label: '学习', rank: [R.knowledge], cats: /教育|学习|校园|考试|应试|考研|语言|职场|职业/, kw: /学习|考研|高考|中考|英语|四六级|数学|教程|课程|自学|笔记|备考|公开课|大学|留学|读书|讲解|背单词|期末|复习|网课/, search: ['学习方法', '考研', '英语学习', '公开课'] },
  science: { label: '科普', rank: [R.knowledge], cats: /科学|科普|自然|天文|物理|化学|生物|医学/, kw: /科学|科普|物理|化学|生物|宇宙|天文|量子|黑洞|实验|进化|地球|基因|细胞|医学|原理|航天|火箭|恐龙|大脑|猜想|数学|为什么/, search: ['科普', '物理科普', '宇宙', '生物科普', '科学实验'] },
  business: { label: '商业', rank: [R.knowledge], cats: /财经|商业|职场|创业|职业/, kw: /商业|创业|公司|品牌|营销|职场|老板|生意|赚钱|副业|电商|管理|行业|市场|企业|融资|上市|裁员|商战/, search: ['商业分析', '创业', '副业', '职场'] },
  finance: { label: '财经', rank: [R.knowledge], cats: /财经|金融|理财|投资/, kw: /理财|投资|基金|股票|A股|美股|经济|财经|存款|利率|房价|贷款|保险|通胀|黄金|工资|存钱|攒钱|财务|楼市|汇率|比特币|负债|养老金/, search: ['理财', '投资', '财经', '存钱'] },
  fitness: { label: '健身', rank: [R.sports], cats: /健身|跑步|瑜伽|减肥|运动综合|运动文化/, kw: /健身|减脂|增肌|减肥|瘦身|跑步|马拉松|瑜伽|训练|体态|腹肌|深蹲|卧推|拉伸|帕梅拉|燃脂|跟练|体能|塑形|马甲线/, search: ['健身', '减脂', '居家跟练', '跑步', '增肌'] },
  food: { label: '美食', rank: [R.food], cats: /美食/, kw: /美食|做饭|菜谱|食谱|料理|烘焙|蛋糕|火锅|烧烤|探店|小吃|面包|家常菜|厨房|厨师|好吃|吃播|奶茶|咖啡|下饭|饺子|面条|米饭|早餐|晚餐|零食|自助|外卖/, search: ['家常菜', '美食制作', '探店', '烘焙', '美食vlog'] },
  lifestyle: { label: '生活', rank: [], cats: /vlog|日常|生活|家居|家装|收纳|随拍/i, kw: /vlog|日常|生活|独居|收纳|租房|搬家|极简|自律|早起|一人食|沉浸式|改造|家居|好物|断舍离|周末|打工人|下班|通勤/i, search: ['vlog', '独居', '收纳', '日常vlog', '生活记录', '租房改造'] },
  beauty: { label: '美妆时尚', rank: [R.fashion], cats: /美妆|护肤|穿搭|时尚|箱包|配饰|发型|美甲/, kw: /底妆|粉底|护肤|口红|化妆|美妆|穿搭|妆|眼影|腮红|遮瑕|防晒|面膜|精华|发型|香水|美甲|变美|唇釉|气垫|显白|显瘦|搭配|时尚|衣橱/, search: ['美妆教程', '护肤', '底妆', '穿搭', '口红试色', '化妆教程'] },
  travel: { label: '旅行', rank: [], cats: /旅游|旅行|出行|户外|露营/, kw: /旅行|旅游|攻略|自驾|露营|徒步|景点|出国|签证|民宿|酒店|古镇|雪山|海岛|citywalk|环游|穷游|航班|高铁|打卡/i, search: ['旅行vlog', '旅游攻略', '自驾游', '露营', '环球旅行'] },
  music: { label: '音乐', rank: [R.music], cats: /音乐|翻唱|演奏|乐器|MV|VOCALOID|电台|歌单|乐评/i, kw: /音乐|翻唱|吉他|钢琴|歌|演奏|乐队|原创|编曲|唱|说唱|古筝|小提琴|架子鼓|专辑|现场|live|MV|旋律|乐评/i, search: ['翻唱', '吉他弹唱', '钢琴', '原创音乐'] },
  art: { label: '绘画手工', rank: [R.animation], cats: /绘画|手工|设计|创意|插画|手书/, kw: /绘画|画画|手绘|板绘|水彩|素描|油画|插画|速写|上色|临摹|手工|建模|雕塑|书法|国画|漫画|原画/, search: ['绘画教程', '板绘', '水彩', '手工', '画画过程'] },
  comedy: { label: '搞笑', rank: [R.kichiku], cats: /搞笑|鬼畜|小剧场|喜剧|整活|脱口秀|相声/, kw: /搞笑|沙雕|爆笑|整活|脱口秀|相声|段子|吐槽|名场面|笑|离谱|抽象|鬼畜|小剧场|模仿|整蛊/, search: ['搞笑', '沙雕日常', '脱口秀', '小剧场', '整活'] },
  writing: { label: '读书写作', rank: [R.knowledge], cats: /人文|历史|文学|读书|阅读|写作/, kw: /写作|读书|文学|小说|作家|诗|散文|书单|阅读|文案|网文|编剧|剧本|名著|红楼梦|鲁迅|文笔|投稿|出版|历史/, search: ['写作', '读书', '文学', '书单推荐', '小说推荐'] },
  parenting: { label: '亲子', rank: [], cats: /亲子|育儿|母婴|萌娃|早教/, kw: /育儿|亲子|宝宝|带娃|辅食|孕|新手爸妈|宝妈|奶爸|幼儿园|早教|萌娃|孩子|女儿|儿子|家庭教育|小学/, search: ['育儿', '亲子日常', '带娃', '宝宝辅食', '家庭教育'] },
  general: { label: '综合', rank: [R.entertainment, R.game, R.knowledge], cats: /./, kw: /./, search: [] },
};

/** Toutiao tags each hot topic with an interest category; these count as niche topics for a Chinese-language player. */
export const TOUTIAO_CATEGORY = {
  finance: ['finance'], business: ['finance'], tech: ['technology', 'digital'], ai: ['technology'], education: ['education'],
  fitness: ['sports', 'health'], gaming: ['game'], food: ['food'], travel: ['travel'], parenting: ['baby'], beauty: ['fashion'],
  music: ['entertainment'], comedy: ['entertainment'], lifestyle: ['health', 'home'],
};

// ---------------- short text posts: Bluesky ----------------

/** Players whose own medium is the short text post (X, Threads, Bluesky) get Bluesky posts mixed into their radar. */
export const SHORT_TEXT_PLATFORMS = ['x', 'threads', 'bluesky'];
/** Platforms whose native format is the vertical short video. YouTube Shorts is the one short-video feed readable without a login, so it stands in for all of them. */
export const SHORT_VIDEO_PLATFORMS = ['tiktok', 'instagram'];

const words = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.trim().split(/\s*\|\s*/).join('|')})(?![\\p{L}\\p{N}])`, 'iu');

/**
 * How the niche's Bluesky accounts are found (live, then cached for two days — see trends.js):
 *   packs  = searches for public starter packs (human-curated account lists such as "Food Writers")
 *   actors = searches over account names + bios
 *   seeds  = handles seen answering on 2026-12-11 (unknown handles are simply skipped by the API)
 *   kw     = what an on-niche post talks about; an account is kept only when enough of its own recent posts match
 * Bluesky's post search (searchPosts) refuses unauthenticated clients, so posts are always reached through their authors.
 */
export const BLUESKY_NICHE = {
  tech: {
    packs: ['tech journalists', 'software developers'], actors: ['tech news', 'technology'],
    seeds: ['techcrunch.com', 'arstechnica.com', 'techconnectify.bsky.social', 'technologyreview.com', 'retrotechdreams.bsky.social'],
    kw: words('tech|technology|software|hardware|apps?|apple|google|microsoft|android|iphone|ipad|linux|windows|macos|ios|chips?|gpus?|cpus?|laptops?|phones?|gadgets?|devices?|open source|developers?|programming|coding|code|browsers?|internet|web|cloud|security|privacy|ai|robots?|computers?|servers?|apis?|bugs?|update|launch\\w*|review|battery|usb|wifi|keyboard|screen|display|pixel|samsung|nvidia|intel|amd|router|ssd|firmware|javascript|python|rust|github|database|compiler|terminal|kernel'),
  },
  ai: {
    packs: ['AI researchers', 'machine learning'], actors: ['AI research', 'machine learning'], seeds: [],
    kw: words('ai|a\\.i\\.|llms?|gpt\\S*|chatgpt|claude|gemini|openai|anthropic|deepmind|machine learning|ml|neural|models?|agents?|transformers?|diffusion|prompt\\w*|training|trained|inference|benchmarks?|alignment|agi|robots?|datasets?|tokens?|compute|nvidia|reasoning|embeddings?|fine-?tun\\w*|hallucinat\\w*|chatbots?|papers?|arxiv|neurips|icml|iclr|rl|reinforcement learning|language models?|generative|copilot|evals?|weights|gradient\\w*|interpretability'),
  },
  gaming: {
    packs: ['game developers', 'video games'], actors: ['video games', 'game dev'], seeds: [],
    kw: words('games?|gaming|gamers?|gamedev|indie|nintendo|playstation|ps5|xbox|steam|switch|rpgs?|jrpgs?|fps|dlc|speedrun\\w*|esports|zelda|mario|pokemon|pokémon|consoles?|trailer|gameplay|studio|patch|boss|levels?|pixel art|unity|unreal|godot|demo|playtest\\w*|kickstarter|roguelike|metroidvania|multiplayer|co-?op|quest|npcs?|controller|arcade|retro|sega|capcom|fromsoft\\w*|elden ring|minecraft|tetris|playing|played|devlog|wishlist\\w*'),
  },
  education: {
    packs: ['teachers', 'education'], actors: ['teacher', 'education'], seeds: [],
    kw: words('teach\\w*|taught|students?|schools?|classrooms?|class|education|learning|learn|college|universit\\w*|professors?|curriculum|lessons?|homework|grades?|grading|kids|literacy|reading|math|maths|exams?|degree|campus|tuition|syllabus|semester|lecture\\w*|phd|academ\\w*|pedagog\\w*|edtech|tutor\\w*|essay\\w*|kindergarten|principal'),
  },
  science: {
    packs: ['science communicators', 'scientists'], actors: ['science', 'science writer'],
    seeds: ['scifri.bsky.social', 'science.org', 'stsci.edu', 'popsci.com', 'wonderofscience.bsky.social', 'ravenscimaven.bsky.social', 'philipcball.bsky.social', 'elakdawalla.bsky.social'],
    kw: words('scien\\w*|research\\w*|study|studies|physic\\w*|biolog\\w*|chemi\\w*|astronom\\w*|astrophys\\w*|space|nasa|telescopes?|jwst|hubble|planets?|planetary|galax\\w*|stars?|species|fossils?|climate|quantum|genom\\w*|genes?|dna|cells?|brains?|neuro\\w*|evolution\\w*|experiments?|lab|data|papers?|oceans?|earth|moon|mars|jupiter|saturn|dinosaurs?|math\\w*|geolog\\w*|volcano\\w*|earthquakes?|asteroids?|comets?|molecul\\w*|proteins?|virus\\w*|bacteria\\w*|ecolog\\w*|birds?|insects?|sharks?|whales?|microscop\\w*|particles?|black holes?|universe|orbit\\w*|rocket\\w*|spacecraft|peer review\\w*'),
  },
  business: {
    packs: ['startup founders', 'indie hackers'], actors: ['startup founder', 'entrepreneur'], seeds: [],
    kw: words('business\\w*|startups?|founders?|compan(?:y|ies)|market\\w*|customers?|revenue|mrr|arr|sales|brand\\w*|ceo|products?|growth|invest\\w*|funding|strategy|hiring|hire|team|pricing|price|profit\\w*|saas|ecommerce|retail|industry|career|jobs?|work|manag\\w*|leader\\w*|launch\\w*|shipp\\w*|ship|users?|bootstrapp\\w*|indie|clients?|freelanc\\w*|newsletter|subscribers?|churn|landing page|side project|build\\w*|built|app|apps|feature\\w*|solo'),
  },
  finance: {
    packs: ['economists', 'personal finance'], actors: ['personal finance', 'investing'], seeds: [],
    kw: words('financ\\w*|invest\\w*|stocks?|markets?|econom\\w*|inflation|rates?|fed|bank\\w*|money|budget\\w*|saving\\w*|retire\\w*|401k|ira|etfs?|bonds?|dividends?|debt|mortgage\\w*|tax\\w*|portfolio|crypto|bitcoin|earnings|gdp|recession|wealth|credit|loans?|prices?|wages?|jobs report|unemployment|labor market|housing|rent|yields?|treasur\\w*|equit\\w*|index funds?|s&p|nasdaq|cpi|payrolls?|productivity|consumer\\w*|spending|income|insurance|interest'),
  },
  fitness: {
    packs: ['runners', 'fitness'], actors: ['running', 'fitness'], seeds: [],
    kw: words('fitness|workouts?|gym|run|runs|ran|running|runners?|marathon\\w*|training|strength|lift\\w*|squats?|deadlift\\w*|yoga|cardio|protein|muscles?|exercis\\w*|miles?|km|race|races|5k|10k|cycling|bike|ride|swim\\w*|recovery|stretch\\w*|health|pace|pr|pb|trail|ultra|triathl\\w*|reps?|sets|bench|hike|hiking|steps|sleep|injur\\w*|coach\\w*'),
  },
  food: {
    packs: ['food writers', 'chefs'], actors: ['food writer', 'recipes'],
    seeds: ['chefreactions.bsky.social', 'chefericfeltman.bsky.social'],
    kw: words('food\\w*|recipes?|cook\\w*|bak\\w*|chefs?|restaurants?|dinner|lunch|breakfast|brunch|eat\\w*|ate|kitchen|meals?|sauces?|bread|cakes?|pasta|soups?|cheese|chicken|wine|coffee|flavou?rs?|delicious|dish\\w*|ingredients?|pizza|desserts?|grill\\w*|roast\\w*|fried|fry|butter|salad|rice|noodles?|tacos?|sandwich\\w*|cookies?|pie|pies|menu|tast\\w*|spic\\w*|garlic|onions?|beans?|eggs?|chocolate|sourdough|vegan|vegetarian|bbq|barbecue|cocktails?|beer|snacks?|potato\\w*|tomato\\w*|cookbook\\w*|oven|simmer\\w*|braise\\w*|stew\\w*|dumplings?'),
  },
  lifestyle: {
    packs: ['gardening', 'minimalism'], actors: ['slow living', 'gardening'], seeds: [],
    kw: words('home|life|habits?|routine|morning|minimal\\w*|declutter\\w*|organi[sz]\\w*|productiv\\w*|self[- ]care|wellness|garden\\w*|decor|cozy|journal\\w*|mindful\\w*|weekend|house|apartment|plants?|simple|tidy|clean\\w*|walk|tea|candle\\w*|knit\\w*|sew\\w*|craft\\w*|thrift\\w*|diy|flowers?|seeds?|compost|harvest\\w*|rest|sleep|reading|books?|quiet|slow'),
  },
  beauty: {
    packs: ['skincare', 'fashion'], actors: ['skincare', 'makeup artist'], seeds: [],
    kw: words('skin\\w*|makeup|beauty|lipsticks?|foundation|serums?|sunscreen|spf|hair\\w*|nails?|fragrances?|perfumes?|mascara|moisturi\\w*|retinol|cosmetic\\w*|fashion|style\\w*|outfits?|dress\\w*|wardrobe|glow\\w*|blush|eyeliner|eyeshadow|cleanser|toner|acne|derm\\w*|manicure|lashes|brows?|runway|vintage|thrift\\w*|sneakers?|jeans|denim|coat|wear\\w*|wore'),
  },
  travel: {
    packs: ['travel writers', 'travel'], actors: ['travel writer', 'travel photography'], seeds: [],
    kw: words('travel\\w*|trips?|flights?|airports?|airlines?|hotels?|cit(?:y|ies)|islands?|beach\\w*|hik\\w*|trails?|trains?|road trip|passports?|visit\\w*|tour\\w*|destinations?|countr(?:y|ies)|mountains?|abroad|vacation|holiday|journey|itinerary|parks?|national park|museum\\w*|street|village|coast|lake|river|ferry|hostel|backpack\\w*|sunset|sunrise|map|border|rail|station|landed|arrived|explor\\w*'),
  },
  music: {
    packs: ['musicians', 'music writers'], actors: ['musician', 'songwriter'], seeds: [],
    kw: words('music\\w*|songs?|albums?|bands?|guitar\\w*|piano|drum\\w*|bass|synth\\w*|record\\w*|tour|gigs?|concerts?|vinyl|playlists?|tracks?|ep|single|mix\\w*|studio|lyrics?|chords?|melod\\w*|singer\\w*|sing\\w*|listen\\w*|jazz|rock|pop|hip[- ]hop|rap|punk|metal|folk|orchestra\\w*|composer\\w*|soundtrack\\w*|remix\\w*|demo|bandcamp|spotify|live show|setlist|riff\\w*|vocal\\w*|producer|release\\w*'),
  },
  art: {
    packs: ['illustrators', 'artists'], actors: ['illustrator', 'comic artist'], seeds: [],
    kw: words('art|arts|artists?|artwork|draw\\w*|drew|paint\\w*|illustrat\\w*|sketch\\w*|commissions?|comics?|design\\w*|watercolou?rs?|ink\\w*|canvas|gallery|portraits?|sculpt\\w*|prints?|characters?|wip|animation|animat\\w*|pixel|doodles?|zine\\w*|poster\\w*|colou?rs?|brush\\w*|pencil\\w*|studio|exhibition|mural\\w*|linocut\\w*|pottery|ceramic\\w*|printmaking|storyboard\\w*|concept art|cover art|fanart'),
  },
  comedy: { packs: ['comedians', 'comedy writers'], actors: ['comedian', 'comedy writer'], seeds: [], kw: /[\s\S]/ },
  writing: {
    packs: ['writers', 'authors'], actors: ['novelist', 'author'], seeds: [],
    kw: words('writ\\w*|wrote|books?|novels?|novella\\w*|drafts?|draft\\w*|edit\\w*|publish\\w*|authors?|story|stories|poems?|poetry|poets?|manuscripts?|agents?|chapters?|read\\w*|fiction|nonfiction|essays?|word count|words|plot\\w*|characters?|prose|quer(?:y|ies|ying)|memoir\\w*|revision\\w*|revis\\w*|sentence\\w*|paragraph\\w*|narrat\\w*|protagonist\\w*|deadline\\w*|outline\\w*|arcs?|bookstore\\w*|librar\\w*|paperback|hardcover|anthology|short story|flash fiction|worldbuilding|pages|typos?|proofs?|copyedit\\w*|blurb\\w*'),
  },
  parenting: {
    packs: ['parents', 'parenting'], actors: ['parenting', 'pediatrician'], seeds: [],
    kw: words('kids?|child\\w*|parent\\w*|toddlers?|bab(?:y|ies)|mom|moms|mum|dad|dads|son|daughter|school|bedtime|teen\\w*|famil\\w*|nap|naps|daycare|preschool|homework|newborn\\w*|diaper\\w*|pregnan\\w*|playground|kindergarten|my \\d+[- ]year[- ]old|the \\d+[- ]year[- ]old|grandkids?|pediatric\\w*|stroller|lunchbox\\w*|snacks?|tantrum\\w*|playdate\\w*'),
  },
  general: { packs: ['writers', 'science communicators'], actors: ['comedian', 'illustrator'], seeds: [], kw: /[\s\S]/ },
};
