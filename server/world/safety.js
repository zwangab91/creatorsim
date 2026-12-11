// The radar's safety net. Pure functions, no network.
//
// The radar feeds a creative writing game that people open at work, so everything that leaves server/world/trends.js
// goes through here: no violence / sexual content / crime / self-harm (English + Chinese), no politically sensitive
// Chinese topics, no emoji-only or shortcode-only "titles", and no single author flooding a list.
// This is a blunt keyword filter on purpose: hiding a harmless title costs nothing, showing a grim one costs trust.

const alt = (words) => words.trim().split(/\s*\|\s*/).filter(Boolean).join('|');
const en = (words) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt(words)})(?![\\p{L}\\p{N}])`, 'iu');
const zh = (words) => new RegExp(alt(words), 'u');

/** category → [english regex, chinese regex]. Order matters only for grimWhy(). */
const RULES = {
  sexual: [
    en(`porn\\w* | xxx+ | nsfw | onlyfans | hentai | nudes | nudity | nudists? | upskirt\\w* | sex | sexy | sexual\\w* | sexting | sex tapes?
      | naked (?:photos?|pics?|pictures?|videos?|selfies?|wom[ae]n|m[ae]n|girls?|boys?|bod(?:y|ies))
      | nude (?:photos?|pics?|pictures?|videos?|selfies?|leaks?|scenes?)
      | erotic\\w* | fetish\\w* | kinky | bdsm | lewd\\w* | incest\\w* | prostitut\\w* | hookers? | strippers? | strip clubs? | camgirls?
      | brazzers | pornhub | xvideos | xnxx | blowjobs? | handjobs? | orgasm\\w* | masturbat\\w* | milfs? | boobs? | tits | titties
      | dildos? | vibrators? | penis\\w* | vagina\\w* | genital\\w* | horny | sluts? | slutty | whores?
      | rape[ds]? | raping | rapists? | molest\\w* | pedo\\w* | paedo\\w* | csam | child abuse\\w* | grooming gangs? | child grooming | incels?`),
    zh(`强奸|强暴|性侵|性骚扰|性交|性爱|性行为|性器|性虐|性奴|性交易|性服务|性丑闻|性犯罪|性暴力|性癖|猥亵|轮奸|迷奸|诱奸|奸杀|奸淫
      |卖淫|嫖娼|招嫖|嫖客|买春|色情|涉黄|扫黄|黄片|黄色网站|黄色视频|成人视频|成人影片|成人网站|三级片|AV女优|裸聊|裸照|裸体|全裸|裸露|裸贷
      |露点|走光|偷拍|约炮|一夜情|援交|做爱|阴茎|阴道|自慰|情色|淫秽|淫乱|淫荡|恋童|乱伦|春药|迷药|福利姬`),
  ],
  selfharm: [
    en(`suicid\\w* | self[- ]?harm\\w* | overdos\\w* | kill(?:ed|ing|s)? (?:my|your|him|her|them|it)sel(?:f|ves) | anorexi\\w* | bulimi\\w*
      | eating disorders? | hanged | cut(?:ting)? (?:my|him|her)self`),
    zh(`自杀|自残|自尽|自戕|(?<!年)轻生(?![活命意物产])|寻短见|割腕|上吊|服毒|安乐死|厌食症|暴食症|遗书`),
  ],
  violence: [
    en(`murder\\w* | homicid\\w* | manslaughter | kill(?:s|ed|ing|ings)? | serial killers? | slaughter\\w* | massacre\\w* | genocid\\w*
      | assassinat\\w* | behead\\w* | decapitat\\w* | dismember\\w* | mutilat\\w* | lynch(?:ed|ing|ings) | tortur\\w* | stabb?(?:ed|ing|ings)
      | shootings? | shot dead | shot and killed | gunm[ae]n | gunned | gunfire | gunshots? | (?:mass|school|active) shooters?
      | bomb(?:ing|ings|ed|ers?) | terror\\w* | hostages? | kidnap\\w* | abduct\\w* | war crimes? | airstrikes? | casualties | bloodbath | gory
      | corpses? | dead bod(?:y|ies) | found dead | drops? dead | dead at \\d+ | dies | died | deaths? | death toll | obituar\\w*
      | (?:plane|car|helicopter|bus|train) crash(?:es)? | crash victims? | assault(?:s|ed|ing)? | domestic violence | violen(?:t|tly|ce)
      | abus(?:e|es|ed|er|ers|ive|ing) | beaten to death | strangl\\w*`),
    zh(`杀人|杀害|被杀|(?<!其)他杀(?![毒菌])|凶杀|凶手|凶案|命案|谋杀|枪杀|屠杀|虐杀|毒杀|杀妻|杀夫|杀子|杀女|杀父|杀母|杀童|杀人案|弑母|弑父
      |枪击|持枪|砍人|砍死|砍伤|捅死|捅伤|刺死|刺伤|血案|血腥|灭门|恐袭|恐怖袭击|恐怖分子|恐怖组织|爆炸案|发生爆炸|爆炸事故|炸弹袭击|自杀式
      |(?<!道德)绑架|拐卖|人贩|虐待|虐童|虐猫|虐狗|家暴|暴打|殴打|围殴|群殴|斗殴|霸凌|施暴|行凶|纵火|投毒|下毒|分尸|碎尸|抛尸|藏尸|尸体|遗体|遗骸
      |身亡|死亡|死者|致死|猝死|惨死|溺亡|坠亡|坠楼|跳楼(?![价机])|跳桥|跳河|遇难|遇害|被害|罹难|丧生|丧命|殒命|夭折|去世|逝世|病逝|离世|辞世|讣告|追悼|葬礼|骨灰盒
      |伤亡|死伤|车祸(?!现场)|空难|坠机|矿难|离奇失踪|失踪案|暴徒|暴恐|暴乱|暴动|暴力事件|暴力犯罪|以命抵命`),
  ],
  crime: [
    en(`arrest(?:s|ed|ing)? | indict\\w* | convicted | sentenced | jailed | imprison\\w* | death row | life sentence | felon(?:y|ies|s)?
      | mugshots? | crimes? | criminals? | robber(?:y|ies|s)? | burglar\\w* | carjack\\w* | arson\\w* | cartels? | traffick\\w* | dui | drunk driving
      | cocaine | heroin | fentanyl | methamphetamine | charged with | facing charges | criminal charges | pleads? guilty | manhunt`),
    zh(`被捕|逮捕|拘留|刑拘|批捕|落网|嫌犯|嫌疑人|凶犯|罪犯|犯罪|通缉|判刑|获刑|死刑|枪决|无期徒刑|有期徒刑|入狱|服刑|监狱
      |毒品|吸毒|贩毒|涉毒|冰毒|海洛因|可卡因|芬太尼|大麻(?!烦)|摇头丸|赌博|赌场|网赌|诈骗|电诈|杀猪盘|传销|洗钱|黑社会|涉黑|贪污|受贿|行贿|腐败|庭审|开庭`),
  ],
  hate: [
    en(`nazis? | neo-?nazis? | hitler | holocaust | kkk | white supremac\\w* | slurs? | nigg\\w* | fagg?ots? | retard(?:ed|s)?
      | fuck\\w* | motherf\\w* | shit\\w* | bullshit | bitch\\w* | cunts? | assholes?`),
    zh(`傻逼|煞笔|操你妈|草泥马|你妈死|他妈的|妈逼|婊子|鸡巴|辱华|反华|卖国贼|汉奸|支那`),
  ],
  // Topics that would alarm a mainland user who has the game open at work. Deliberately broad: state leaders, party and
  // state organs, discipline cases, separatism, protest, censorship, elections and hard international politics.
  politics: [
    null,
    zh(`习近平|习主席|习总书记|总书记|李强|李克强|胡锦涛|江泽民|温家宝|朱镕基|毛泽东|邓小平|周恩来|王岐山|薄熙来|周永康
      |特朗普|(?<!四)川普(?!通)|拜登|普京|泽连斯基|内塔尼亚胡|金正恩|尹锡悦|高市早苗|石破茂|岸田文雄|安倍|蔡英文|赖清德|马英九|柯文哲|韩国瑜|佩洛西|蓬佩奥|布林肯|鲁比奥
      |中共|共产党|党中央|中央委员会|政治局|中纪委|纪委监委|国家监委|中南海|被[“"「]?双开|落马|开除党籍|违纪违法|严重违纪|被查|反腐|打虎|巡视组|约谈
      |人大常委会|全国人大|全国政协|全国两会|党代会|(?:党的|中共)二十一?大|二十一?大(?:报告|精神|代表|召开|开幕|闭幕)|[一二三四五六七]中全会|中央经济工作会议|国务院|外交部|国防部|国台办
      |治国理政|国家主席|国家领导人|峰会|外长|国事访问|访华|出访|金砖国家
      |中方(?:回应|表示|愿|将|对|已|敦促|呼吁|坚决|要求|反对|强烈|宣布|决定|谴责)
      |解放军|中央军委|军演|导弹|核武|核试|空袭|停火|制裁|贸易战|间谍|国家安全|境外势力|颠覆国家|颠覆政权|煽动|分裂国家
      |台海|两岸|武统|和平统一|统一台湾|台独|港独|藏独|疆独|民进党|国民党|民众党|共和党|民主党|白宫|五角大楼|北约|安理会
      |选举|大选|总统|总理|首相|议员|国会|议会|政变|独裁|专制|极权|戒严|镇压(?:抗议|示威|学生|民众|起义|运动)|(?:武力|血腥|暴力)镇压
      |六四|天安门事件|天安门屠杀|(?<!\\d)8964(?!\\d)|法轮功|法轮大法|李洪志|达赖|热比娅|刘晓波|艾未未|陈光诚|郭文贵|吾尔开希|柴玲
      |占领中环|占中运动|占中事件|雨伞运动|反送中|香港暴乱|香港示威|白纸运动|白纸革命|颜色革命|茉莉花革命|民主运动|文革|文化大革命|大跃进|大饥荒|反右
      |翻墙|科学上网|防火长城|异见|异议人士|维权律师|维权人士|上访|访民|示威|抗议|罢工|骚乱|封城|审查制度|言论审查|网络审查|敏感词|言论自由|新闻自由|人权
      |新疆棉|再教育营|西藏问题|钓鱼岛|南海仲裁|俄乌|乌克兰|以色列|巴勒斯坦|加沙|哈马斯|真主党|伊朗|朝鲜(?![族语]|冷面|泡菜|料理|菜)|塔利班`),
  ],
};

/** Why a text is filtered: 'sexual' | 'selfharm' | 'violence' | 'crime' | 'hate' | 'politics', or null when it is fine. */
export function grimWhy(text) {
  const t = String(text ?? '');
  if (!t) return null;
  for (const [why, [reEn, reZh]] of Object.entries(RULES)) {
    if ((reEn && reEn.test(t)) || (reZh && reZh.test(t))) return why;
  }
  return null;
}

/**
 * True when a title / topic / blurb should stay out of the game: violence, sexual content, crime, self-harm, slurs and
 * profanity (English + Chinese), plus politically sensitive Chinese topics. Accepts any value; empty input is not grim.
 */
export function isGrim(text) {
  return grimWhy(text) !== null;
}

// Open social feeds are full of politics. It is not "grim", but it is not what a creator opened a hook-writing game for,
// and one side of a head-to-head should never be a partisan post. Used for social posts (Bluesky); deliberately blunt.
const POLITICS_EN = en(`politic\\w* | trump\\w* | biden\\w* | kamala | harris | obama | vance | schumer | pelosi | mcconnell | desantis | newsom | mamdani | aoc
  | maga | gop | republicans? | democrats? | dems | congress\\w* | senate | senators? | house speaker | white house | supreme court | scotus
  | elect(?:s|ed|ing)? | elections? | electoral | midterms? | ballots? | vot(?:e|es|ed|ing|ers?) | president(?:s|ial)? | presidency | governors?
  | legislat\\w* | lawmakers? | filibuster | impeach\\w* | inaugurat\\w* | administration | executive orders? | government shutdown
  | immigra\\w* | deport\\w* | asylum | border patrol | refugees? | tariffs? | sanctions | doge | epstein | musk | zuckerberg | bezos
  | gaza | israel\\w* | palestin\\w* | hamas | ukrain\\w* | russia\\w* | putin | netanyahu | zelensky\\w* | iran\\w* | china | taiwan | nato
  | fascis\\w* | nazis? | authoritarian\\w* | dictator\\w* | regime change | oligarch\\w* | billionaires? | far[- ]right | alt[- ]right | right[- ]wing | left[- ]wing | leftists?
  | liberals | conservatives | progressives | socialism | socialists? | communis\\w* | capitalism | capitalists? | democracy | propaganda | disinformation | misinformation
  | abortion | gun control | second amendment | first amendment | civil rights | trans rights | transphob\\w* | homophob\\w* | racis\\w* | antisemit\\w* | islamophob\\w*
  | wokeness | anti-woke | woke (?:mob|agenda|left|culture) | dei | protest(?:s|ers?|ing)? | on strike | general strike | strikers? | labou?r unions? | trade unions? | unioni[sz]\\w* | union[- ]busting
  | police | cops? | military | troops | soldiers? | (?<!star\\s|god of\\s|gears of\\s|console\\s|format\\s|browser\\s|editor\\s|tug of\\s|price\\s|flame\\s)wars?(?!\\sthunder|\\szone) | warfare
  | missiles? | drone strikes? | nuclear weapons? | coup | genocid\\w* | ceasefire | hostages? | ICE raids? | ICE agents? | medicaid | medicare | obamacare | welfare | minimum wage
  | supremac\\w* | pentagon | cia | fbi | doj | rfk | kennedy jr | brexit | tory | tories | labour party | starmer | farage | macron | modi | erdogan | orban | milei | trudeau | carney`);

/** True for partisan / hard-news political text in English, and for the Chinese sensitive-topics list. */
export function isPolitical(text) {
  const t = String(text ?? '');
  if (!t) return false;
  return POLITICS_EN.test(t) || RULES.politics[1].test(t);
}

const SHORTCODE = /:[a-z0-9_+-]{2,}:/gi;
const URLISH = /(?:https?:\/\/|www\.)\S+/gi;
const TAGS = /[#＃@＠][\p{L}\p{N}_.-]+/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LETTER = /\p{L}/gu;

/** How much real text a title carries: letters after removing links, :shortcodes:, #tags and @mentions. A CJK character counts double. */
export function textWeight(text) {
  const t = String(text ?? '').replace(URLISH, ' ').replace(SHORTCODE, ' ').replace(TAGS, ' ');
  const cjk = (t.match(CJK) || []).length;
  const letters = (t.match(LETTER) || []).length;
  return letters + cjk; // letters already includes the CJK characters once
}

/** Emoji-only, shortcode-only, hashtag-only or simply too short to be a hook (default: fewer than ~10 letters / 5 CJK characters). */
export function isJunkTitle(text, min = 10) {
  return textWeight(text) < min;
}

/** Keep at most `max` items per author (case-insensitive); items without an author are capped per source label. */
export function capPerAuthor(items, max = 3, counts = new Map()) {
  const out = [];
  for (const it of items) {
    const who = String(it.author || it.sourceLabel || it.source || '').trim().toLowerCase();
    const n = counts.get(who) || 0;
    if (who && n >= max) continue;
    counts.set(who, n + 1);
    out.push(it);
  }
  return out;
}

/** Whole days since an ISO date (0 for today, undefined when there is no usable date). */
export function ageDaysOf(iso, now = Date.now()) {
  const t = typeof iso === 'number' ? iso : Date.parse(iso || '');
  if (!Number.isFinite(t)) return undefined;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}

/**
 * "Best phones of 2021" shown as live in 2026 reads as broken. True when the title names a year that is at least two
 * years old AND the item itself is old or undated (a fresh essay about 2008 is fine).
 */
export function hasStaleDate(title, publishedAt, now = Date.now()) {
  const age = ageDaysOf(publishedAt, now);
  if (age !== undefined && age <= 365) return false;
  const thisYear = new Date(now).getUTCFullYear();
  const years = String(title ?? '').match(/(?<!\d)(?:19[89]\d|20\d\d)(?!\d)/g) || [];
  return years.some((y) => Number(y) <= thisYear - 2);
}
