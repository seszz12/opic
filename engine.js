// 답변 분석 엔진. 규칙과 측정값만 쓴다 (AI 호출 없음, 임의 점수 없음).
(function () {
  const PAST_IRR = ('was were went had did made got took saw came ate bought thought felt met said told found gave knew left spent ran wrote heard slept drank drove flew forgot lost paid sat stood began became brought built caught chose fell grew kept sent spoke swam taught understood woke wore won broke could couldn\'t didn\'t wasn\'t weren\'t').split(' ');
  const ED_NOT_PAST = ('tired excited interested bored crowded relaxed surprised worried scared embarrassed need bed red hundred feed speed indeed seed weed shed fed used married packed booked delayed canceled disappointed moved shocked refreshed addicted').split(' ');
  const CONNECTORS = [
    'and', 'because', 'so', 'but', 'and then', 'after that', 'also', 'however', 'although', 'when', 'while', 'after', 'before', 'if', 'until', 'whenever', 'as soon as',
    'for example', 'for instance', 'first of all', 'finally', 'at first', 'in the end', 'since then', 'these days', 'later', 'one day', 'the next day', 'the next morning', 'at that time',
    'actually', 'to be honest', 'luckily', 'unfortunately', 'suddenly', 'all of a sudden', 'overall', 'anyway', "that's why",
    'on top of that', 'instead', 'on the other hand', 'compared to', 'as a result', 'especially', 'such as', 'even though', 'in the past', 'back then',
  ];
  const FEELINGS = ('happy sad excited nervous tired surprised bored relaxed angry proud embarrassed disappointed worried scared thankful lucky glad upset frustrated shocked moved comfortable stressful stressed fun amazing great terrible awesome unforgettable relief refreshed annoying exhausted peaceful cozy miss love enjoy favorite nice beautiful delicious convenient special hard tiring lucky interesting exciting boring calm good bad easy difficult crowded expensive cheap friendly kind clean fresh quiet simple sorry thank').split(' ');
  const BASE2PAST = { go: 'went', eat: 'ate', see: 'saw', meet: 'met', have: 'had', buy: 'bought', take: 'took', watch: 'watched', visit: 'visited', play: 'played', am: 'was', are: 'were', is: 'was', feel: 'felt', get: 'got', make: 'made', do: 'did', stay: 'stayed', drink: 'drank', walk: 'walked', live: 'lived', work: 'worked', like: 'liked', want: 'wanted', think: 'thought', study: 'studied' };
  const PAST2BASE = { went: 'go', had: 'have', saw: 'see', ate: 'eat', did: 'do', got: 'get', made: 'make', took: 'take', came: 'come', bought: 'buy', knew: 'know', was: 'be', were: 'be', liked: 'like', wanted: 'want' };
  const THIRD = { "don't": "doesn't", have: 'has', like: 'likes', go: 'goes', live: 'lives', work: 'works', want: 'wants' };
  const PLUR = { is: 'are', was: 'were', has: 'have', "doesn't": "don't", likes: 'like', goes: 'go' };
  const ED_ADJ = { boring: 'bored', interesting: 'interested', exciting: 'excited', tiring: 'tired', surprising: 'surprised', confusing: 'confused' };
  const ADV2ADJ = { happily: 'happy', sadly: 'sad', badly: 'bad', nicely: 'nice', comfortably: 'comfortable' };
  const ing = (v) => (/e$/.test(v) && !/ee$/.test(v) ? v.slice(0, -1) : v) + 'ing';
  const plural = (n) => (/[^aeiou]y$/.test(n) ? n.slice(0, -1) + 'ies' : n + 's');

  // 한국어 학습자가 자주 틀리는 패턴. fix가 null이면 설명만 보여 준다.
  // tag: 취약점 집계용 범주
  const THIRD_SKIP = /\b(do|does|did|didn't|doesn't|don't|let|lets|make|makes|made|help|helps|helped|see|saw|watch|watched|can|could|will|would|should|might|must|to)\s+(\w+\s+)?$/i;
  const P = (re, fix, why, tag, soft, skip) => ({ re, fix, why, tag, soft: !!soft, skip });
  const PATTERNS = [
    P(/\bI am agree\b/gi, 'I agree', 'agree는 일반동사라서 be동사(am)와 함께 쓰지 않아요.', '동사 형태'),
    P(/\bI born\b/gi, 'I was born', '"태어나다"는 수동태 be born으로 말해요.', '동사 형태'),
    P(/\b(am|is|are|was|were) (go|live|work|want|have|think|study|play)\b(?!ing)/gi,
      (m, be, v) => (/was|were/i.test(be) ? BASE2PAST[v.toLowerCase()] || v : v), 'be동사와 일반동사를 함께 쓰지 않아요. 일반동사만 쓰거나, 진행형이면 -ing를 붙여요.', '동사 형태'),
    P(/\b(go|went|going|gone) to (shopping|swimming|hiking|jogging|camping|fishing|skiing)\b/gi, '$1 $2', 'go shopping, go hiking처럼 "go + ~ing"에는 to를 넣지 않아요.', '전치사'),
    P(/\b(go|went|come|came|going|coming|got|get|arrive|arrived) (back )?to (home|there|here|abroad|downtown|overseas)\b/gi, '$1 $2$3', 'home, there, here, abroad는 그 자체가 "~에/~로"라는 뜻이라 to를 붙이지 않아요.', '전치사'),
    P(/\b(in|at|to) abroad\b/gi, 'abroad', 'abroad 앞에는 전치사를 쓰지 않아요.', '전치사'),
    P(/\blisten(ed|ing)? (music|songs?|the radio|k-?pop|podcasts?)\b/gi, 'listen$1 to $2', 'listen 뒤에 듣는 대상이 오면 to가 필요해요.', '전치사'),
    P(/\b(discuss|discussed|mention|mentioned) about\b/gi, '$1', 'discuss, mention은 about 없이 바로 목적어를 써요.', '전치사'),
    P(/\bmarried with\b/gi, 'married to', '"~와 결혼하다"는 married to예요.', '전치사'),
    P(/\bin (last|next|this) (week|weekend|month|year|summer|winter|morning|saturday|sunday)\b/gi, '$1 $2', 'last, next, this가 붙은 시간 표현 앞에는 전치사를 쓰지 않아요.', '전치사'),
    P(/\bat (the )?(morning|afternoon|evening)\b/gi, 'in the $2', 'morning, afternoon, evening은 in the와 함께 써요.', '전치사'),
    P(/\bin (the )?night\b/gi, 'at night', '"밤에"는 at night이에요.', '전치사'),
    P(/\bin (monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekends?)\b/gi, 'on $1', '요일과 weekend 앞에는 on을 써요.', '전치사'),
    P(/\bsince (\d+|one|two|three|four|five|six|a few|several|many) (years?|months?|weeks?|days?)\b/gi, 'for $1 $2', '기간(3년 동안)은 for, 시작 시점(2020년부터)은 since예요.', '전치사'),
    P(/\b(arrive|arrived) to\b/gi, '$1 at', 'arrive 뒤에는 at(장소)이나 in(도시)을 써요.', '전치사'),
    P(/\bdifferent with\b/gi, 'different from', '"~와 다르다"는 different from이에요.', '전치사'),
    P(/\bsame with\b/gi, 'the same as', '"~와 같다"는 the same as예요.', '전치사'),
    P(/\bexplain (me|him|her|us|them)\b/gi, 'explain to $1', 'explain 뒤에 사람이 오면 to가 필요해요.', '전치사'),
    P(/\bsaid (me|him|her|us|them)\b/gi, 'told $1', '"~에게 말했다"는 told + 사람이에요. said 뒤에는 사람을 바로 쓰지 않아요.', '단어 선택'),
    P(/\btold to (me|him|her|us|them)\b/gi, 'told $1', 'tell은 to 없이 바로 사람을 써요.', '전치사'),
    P(/\bI (very|really very) like\b/gi, 'I really like', 'very는 동사를 꾸미지 못해요. really like 또는 like ~ very much로 말해요.', '어순'),
    P(/\b(people|they|we|my friends|friends|my parents) (is|was|has|doesn't|likes|goes)\b/gi, (m, s, v) => s + ' ' + PLUR[v.toLowerCase()], '주어가 복수이면 동사도 복수형으로 맞춰요.', '수 일치', false, /\b(of|with|to|for|about|at|from|meeting|met|meet|seeing|see|saw|visiting|visit|visited|calling|call|called|like|love|help|helping|and)\s+$/i),
    P(/\b(i) (has)\b/gi, 'I have', 'I 뒤에는 have를 써요.', '수 일치'),
    P(/\b(we|they) was\b/gi, '$1 were', 'we, they의 과거 be동사는 were예요.', '수 일치'),
    P(/\bI were\b/gi, 'I was', 'I의 과거 be동사는 was예요.', '수 일치'),
    P(/\bthere (is|was) (many|a lot of|lots of|some|two|three|several) (\w+s|people|children|men|women)\b/gi, (m, be, q, n) => 'there ' + (/is/i.test(be) ? 'are' : 'were') + ' ' + q + ' ' + n, '뒤에 오는 명사가 복수이면 There are / There were를 써요.', '수 일치'),
    P(/\b(he|she|it|my (?:friend|mom|mother|dad|father|brother|sister|wife|husband|boss)) (don't|have|like|go|live|work|want)\b/gi,
      (m, s, v) => s + ' ' + THIRD[v.toLowerCase()], '주어가 3인칭 단수(he, she, my friend)이면 현재형 동사에 -s를 붙여요.', '수 일치', false, THIRD_SKIP),
    P(/\bmore (better|easier|bigger|cheaper|faster|smaller|happier|older|younger|healthier|worse)\b/gi, '$1', '-er 비교급에는 more를 겹쳐 쓰지 않아요. 강조하려면 much를 써요.', '비교 표현'),
    P(/\bprefer (\w+) than\b/gi, 'prefer $1 to', 'prefer A to B로 말해요.', '비교 표현'),
    P(/\bI am ((?:not |so |very |really )*)(boring|interesting|exciting|tiring|surprising|confusing)\b/gi, (m, adv, a) => 'I am ' + (adv || '') + ED_ADJ[a.toLowerCase()], '내가 느끼는 감정은 -ed(bored), 그런 감정을 주는 대상은 -ing(boring)예요.', '단어 선택'),
    P(/\bI was ((?:not |so |very |really )*)(boring|interesting|exciting|tiring|surprising|confusing)\b/gi, (m, adv, a) => 'I was ' + (adv || '') + ED_ADJ[a.toLowerCase()], '내가 느끼는 감정은 -ed(bored), 그런 감정을 주는 대상은 -ing(boring)예요.', '단어 선택'),
    P(/\bfeel(s|ing)? (happily|sadly|badly|nicely|comfortably)\b/gi, (m, s, a) => 'feel' + (s || '') + ' ' + ADV2ADJ[a.toLowerCase()], 'feel 뒤에는 부사가 아니라 형용사를 써요.', '단어 선택'),
    P(/\b(didn't|did not|doesn't|don't) (went|had|saw|ate|did|got|made|took|came|bought|knew|was|were|liked|wanted)\b/gi, (m, d, v) => d + ' ' + PAST2BASE[v.toLowerCase()], "didn't, don't 뒤에는 항상 동사원형이 와요.", '시제'),
    P(/\b(yesterday|last (?:night|week|weekend|month|year|summer|winter|time|saturday|sunday)|(?:\w+ )?(?:days?|weeks?|months?|years?) ago),? (i|we) (go|eat|see|meet|have|buy|take|watch|visit|play|am|are|feel|get|make|do|stay|drink|walk)\b/gi,
      (m, t, s, v) => t + ', ' + (s.toLowerCase() === 'i' ? 'I' : s) + ' ' + BASE2PAST[v.toLowerCase()], '과거를 나타내는 말(yesterday, last ~, ~ ago)이 있으면 동사도 과거형으로 써요.', '시제'),
    P(/\b(i|we) (go|eat|see|meet|buy|watch|visit) ([^.,]{0,20}?) ?\b(yesterday|last (?:night|week|weekend|month|year))\b/gi,
      (m, s, v, mid, t) => (s.toLowerCase() === 'i' ? 'I' : s) + ' ' + BASE2PAST[v.toLowerCase()] + ' ' + (mid ? mid + ' ' : '') + t, '과거를 나타내는 말(yesterday, last ~)이 있으면 동사도 과거형으로 써요.', '시제'),
    P(/\benjoy(ed|s)? to (\w+)\b/gi, (m, s, v) => 'enjoy' + (s || '') + ' ' + ing(v), 'enjoy 뒤에는 to가 아니라 -ing 형태가 와요.', '동사 형태'),
    P(/\blook(ing)? forward to (meet|see|go|visit|travel|hear)\b/gi, (m, i, v) => 'look' + (i || '') + ' forward to ' + ing(v), 'look forward to 뒤에는 -ing 형태가 와요.', '동사 형태'),
    P(/\b(can|will|should|must|could|would|might) to (\w+)\b/gi, '$1 $2', '조동사(can, will, should) 뒤에는 to 없이 동사원형이 와요.', '동사 형태'),
    P(/\b(want|wanted|need|needed|decided|plan|planned|try|tried|hope) (go|eat|see|buy|visit|travel|watch|play|meet|take|learn|study|work|live|have|be|do|make)\b/gi, '$1 to $2', '이 동사들 뒤에 다른 동사가 오면 to가 필요해요. (want to go)', '동사 형태'),
    P(/\bI used to (\w+)ing\b/gi, null, 'used to 뒤에는 동사원형이 와요. (I used to play)', '동사 형태'),
    P(/\bevery (days|weeks|months|years|weekends|mornings)\b/gi, (m, n) => 'every ' + n.slice(0, -1), 'every 뒤에는 단수 명사가 와요.', '명사·관사'),
    P(/\b(informations|advices|homeworks|furnitures|stuffs|equipments|luggages|musics)\b/gi, (m) => m.slice(0, -1), '셀 수 없는 명사라서 -s를 붙이지 않아요.', '명사·관사'),
    P(/\bmuch (people|friends|things|places|times|movies|songs)\b/gi, 'many $1', '셀 수 있는 명사에는 many를 써요.', '명사·관사'),
    P(/\bmany (money|homework|work|information|traffic)\b/gi, 'a lot of $1', '셀 수 없는 명사에는 much나 a lot of를 써요.', '명사·관사'),
    P(/\b(many|several|two|three|four|five|a few) (friend|movie|song|place|thing|day|hour|time|year|book|restaurant|cafe|store|country|city)\b(?!s|ies)/gi, (m, q, n) => q + ' ' + plural(n), '둘 이상이면 명사를 복수형으로 써요.', '명사·관사'),
    P(/\ba ((?!university|user|usual|one|european|unique|useful|uniform|used)[aeiou]\w+)\b/gi, 'an $1', '모음 소리로 시작하는 단어 앞에는 an을 써요.', '명사·관사'),
    P(/\bI(?:'m| am) (\d+|twenty|thirty|forty|fifty)([- ]\w+)? years\b(?! old)/gi, (m) => m + ' old', '나이는 "years old"까지 말해요.', '명사·관사'),
    P(/\beat(ing)? (a |my |some )?(medicine|pills?)\b/gi, 'take $2$3', '약은 eat이 아니라 take를 써요.', '단어 선택'),
    P(/\bopen(ed)? the (tv|light|lights|radio|computer)\b/gi, 'turn$1 on the $2', '전자기기를 켜는 것은 turn on이에요.', '단어 선택'),
    P(/\bplay(ed|ing)? with my (friends?)\b/gi, null, '성인이 친구와 "놀다"는 hang out with my friends가 자연스러워요. (play는 아이들 놀이나 게임·운동)', '단어 선택', true),
    P(/\b(it|that|the trip|the movie|the party) was (very |so |really )?funny\b/gi, null, '"즐거웠다"는 fun, "웃겼다"는 funny예요. 뜻에 맞게 썼는지 확인하세요.', '단어 선택', true),
    P(/\bvery (delicious|amazing|awesome|perfect|terrible|fantastic|huge|exhausted)\b/gi, 'really $1', '이미 뜻이 강한 형용사에는 very 대신 really가 자연스러워요.', '단어 선택', true),
  ];
  // 앞에 조동사나 사역동사가 있으면 "he go"가 맞는 문장일 수 있어 3인칭 규칙을 건너뛴다

  function tokenize(text) {
    return (text.toLowerCase().replace(/[’`]/g, "'").match(/[a-z0-9]+(?:'[a-z]+)?/g)) || [];
  }
  function tidy(text) {
    let s = text.replace(/\s+/g, ' ').trim();
    s = s.replace(/\bi\b/g, 'I').replace(/\bi'(m|ve|ll|d)\b/g, "I'$1");
    s = s.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return s;
  }

  function findErrors(text) {
    const errors = [];
    let fixed = text;
    PATTERNS.forEach((p, idx) => {
      p.re.lastIndex = 0;
      fixed = fixed.replace(p.re, function (m) {
        const args = arguments;
        const offset = args[args.length - 2];
        const whole = args[args.length - 1];
        if (p.skip && p.skip.test(whole.slice(0, offset))) return m;
        let rep = null;
        if (typeof p.fix === 'function') rep = p.fix.apply(null, args);
        else if (typeof p.fix === 'string') rep = m.replace(new RegExp(p.re.source, 'i'), p.fix);
        if (rep != null) rep = rep.replace(/\s+/g, ' ').trim();
        if (rep != null && rep.toLowerCase() === m.toLowerCase()) return m;
        errors.push({ found: m, fix: rep, why: p.why, tag: p.tag, soft: p.soft });
        return rep == null ? m : rep;
      });
    });
    return { errors, corrected: tidy(fixed) };
  }

  const MODES = {
    one: { ko: '한 문장', sec: 15, words: 6, conn: 0 },
    s30: { ko: '30초', sec: 30, words: 40, conn: 3 },
    s60: { ko: '1분', sec: 60, words: 80, conn: 4 },
  };

  function analyze(text, sec, q, mode) {
    const M = MODES[mode] || MODES.s60;
    const raw = (text || '').trim();
    const toks = tokenize(raw);
    const low = ' ' + toks.join(' ') + ' ';
    const words = toks.length;
    const uniq = new Set(toks).size;
    const wpm = sec > 3 && words ? Math.round(words / (sec / 60)) : null;

    const conn = CONNECTORS.filter((c) => low.indexOf(' ' + c + ' ') >= 0);
    // 더 긴 표현에 포함된 연결어("first of all" 안의 "first")는 따로 세지 않는다
    const connSet = conn.filter((c) => !conn.some((o) => o !== c && (' ' + o + ' ').indexOf(' ' + c + ' ') >= 0 && countOf(low, o) >= countOf(low, c)));
    const past = toks.filter((t) => PAST_IRR.indexOf(t) >= 0 || (/[a-z]{2,}ed$/.test(t) && ED_NOT_PAST.indexOf(t) < 0));
    const future = (low.match(/ (will|i'll|we'll|going to|gonna|plan to|planning to) /g) || []).length;
    const perfect = (low.match(/ (have|has|i've|we've) (never |ever |already |just )?(been|seen|done|gone|had|worked|lived|known|visited|tried|eaten|watched) /g) || []).length;
    const usedTo = / used to /.test(low);
    const nowWords = / (now|these days|nowadays|today|currently|recently) /.test(low);
    const feelings = FEELINGS.filter((f) => low.indexOf(' ' + f + ' ') >= 0);
    const hasReason = / (because|that's why|the reason|so (i|we|it|they|my|there|the|he|she|people|many|everything|you)) /.test(low);
    const hasExample = / (for example|for instance|such as|especially) /.test(low);
    const hasDetail = /\d/.test(raw) || / (one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|hour|hours|minutes|years|months|weeks|times|near|next to|in front of|last|ago|every|always|usually|often|sometimes|at home|at work|downtown|weekend|weekends|morning|afternoon|evening|night|yesterday|year|month|week|when i was) /.test(low);
    const hasClose = / (overall|anyway|that's why|since then|that's all|that's pretty much it|someday|i hope|in the end|thank you) /.test(low);
    const questions = (low.match(/(?<= )(can i|could i|could you|can you|do you|is there|are there|is it|is breakfast|how much|how long|how many|how about|what time|what kind|what|where|which|should i|should we|shall we|do we|would you)(?= )/g) || []).length;
    const altern = (low.match(/(?<= )(how about|what about|instead|or we could|or|if that|if you|can we|could we|could you|another|is there)(?= )/g) || []).length;
    const sorry = / (sorry|apologize|excuse me|i'm afraid) /.test(low);

    const { errors, corrected } = findErrors(raw);

    // 가장 많이 반복한 내용어
    const STOP = ('i a an the to and of in on at it is was my we you he she they that this for with so but be am are do did have had me our very really not there then when as or if from by about just also').split(' ');
    const freq = {};
    toks.forEach((t) => { if (STOP.indexOf(t) < 0 && t.length > 2) freq[t] = (freq[t] || 0) + 1; });
    const rep = Object.keys(freq).filter((k) => freq[k] >= 4 && freq[k] / Math.max(words, 1) > 0.045).sort((a, b) => freq[b] - freq[a]).slice(0, 2).map((k) => ({ w: k, n: freq[k] }));
    const andN = countOf(low, 'and');

    // 점검 항목: 통과 여부와 근거만 표시한다
    const checks = [], extras = [];
    const add = (id, ok, label, detail, tip, opt) => (opt ? extras : checks).push({ id, ok, label, detail, tip });
    const t = q ? q.type : 'desc';
    const needW = t === 'role' && mode === 's60' ? 60 : M.words;
    add('length', words >= needW, '분량', words + '단어 (목표 ' + needW + '단어 이상)',
      '문장 하나를 말한 뒤 "because ~"나 "For example, ~"로 한 문장을 더 붙여 보세요.');
    if (mode !== 'one') {
      add('conn', connSet.length >= M.conn, '문장 연결', connSet.length ? '연결어 ' + connSet.length + '종류: ' + connSet.slice(0, 6).join(', ') : '연결어가 감지되지 않았어요',
        'and만 쓰지 말고 because, so, but, when, after that을 섞어 보세요.');
    }
    if (t === 'past') {
      add('tense', past.length >= (mode === 'one' ? 1 : 3), '시제 (과거 경험 질문)', '과거형 동사 ' + past.length + '개' + (past.length ? ': ' + uniqArr(past).slice(0, 6).join(', ') : ''),
        '경험을 묻는 질문에는 went, was, had처럼 과거형으로 답해요.');
    } else if (t === 'compare') {
      add('tense', (past.length >= 2 || usedTo) && nowWords, '시제 (비교·변화 질문)', (usedTo ? 'used to 사용 · ' : '') + '과거형 ' + past.length + '개 · ' + (nowWords ? '현재 표현 있음' : '현재 표현(now, these days) 없음'),
        '"I used to ~, but now I ~" 틀로 과거와 현재를 둘 다 말해요.');
    } else if (t === 'role') {
      add('ask', questions >= 3, '질문하기', '질문 표현 ' + questions + '개 (목표 3개 이상)', 'How much ~? Is there ~? Can I ~? 처럼 질문을 3개 이상 해요.');
    } else if (t === 'problem') {
      add('alt', altern >= 2, '대안 제시', '대안 표현 ' + altern + '개 (목표 2개 이상)' + (sorry ? ' · 상황 설명/사과 있음' : ''), 'How about ~ instead? / If that is not possible, could you ~? 로 대안을 2개 이상 말해요.');
    } else if (mode !== 'one') {
      add('tense', past.length <= Math.max(2, words * 0.08) || nowWords || words < 20, '시제 (현재 습관·묘사 질문)', '과거형 ' + past.length + '개', '지금의 습관이나 모습을 말할 때는 현재형을 기본으로 써요.');
    }
    if (mode !== 'one' && t !== 'role' && t !== 'problem') {
      add('reason', hasReason, '이유', hasReason ? '이유를 말했어요' : '이유 표현(because, so)이 없어요', '좋아하는 이유, 그렇게 한 이유를 한 문장 넣어 보세요.');
      add('detail', hasDetail, '구체적인 정보', hasDetail ? '숫자·시간·장소 표현이 있어요' : '숫자, 시간, 장소 표현이 없어요', '언제, 어디서, 누구와, 몇 번 같은 정보를 넣으면 구체적으로 들려요.');
      add('feeling', feelings.length > 0, '느낌·평가', feelings.length ? feelings.slice(0, 5).join(', ') : '느낌이나 평가 표현이 없어요', 'It was ~. / I felt ~. 로 느낌을 한 문장 덧붙여요.');
    }
    if (mode === 's60') {
      add('example', hasExample, '예시', hasExample ? '예시를 들었어요' : '예시 표현이 없어요', 'For example, ~ 로 예를 하나 들어 보세요.', true);
      add('close', hasClose, '마무리', hasClose ? '마무리 문장이 있어요' : '마무리 문장이 없어요', "That's why ~ / Overall, ~ / Since then, ~ 로 끝내요.", true);
    }

    // 참고 범위: 공식 등급이 아니라 측정값으로 본 단계
    const hard = errors.filter((e) => !e.soft).length;
    const passed = checks.filter((c) => c.ok).length;
    const tenseOk = !checks.some((c) => (c.id === 'tense' || c.id === 'ask' || c.id === 'alt') && !c.ok);
    let band, why;
    if (words < 25) { band = 0; }
    else if (words < 50 || connSet.length < 3) { band = 1; }
    else if (words < needW || connSet.length < 4 || !tenseOk || hard > Math.max(2, words / 30)) { band = 2; }
    else if (passed >= checks.length - 1) { band = 3; }
    else { band = 2; }
    const BANDS = [
      { name: '단어·짧은 문장 단계', ref: 'NH~IL 부근' },
      { name: '문장 나열 단계', ref: 'IL~IM1 부근' },
      { name: '문장 연결 단계', ref: 'IM2~IM3 부근' },
      { name: '문단 구성 단계', ref: 'IM3~IH 부근' },
    ];
    why = [words + '단어', '연결어 ' + connSet.length + '종류', '점검 ' + passed + '/' + checks.length + ' 통과', '감지된 오류 ' + hard + '건'];

    const usedKeys = [], missKeys = [];
    if (q) q.keys.forEach((k) => {
      const core = tokenize(k.en.replace(/~|\/.*$/g, '')).filter((w) => STOP.indexOf(w) < 0);
      const hit = core.length && core.every((w) => toks.some((x) => x === w || x.indexOf(w.slice(0, Math.max(4, w.length - 2))) === 0));
      (hit ? usedKeys : missKeys).push(k);
    });

    return { raw, words, uniq, sec, wpm, conn: connSet, past: past.length, future, perfect, feelings, errors, corrected, checks, extras, passed, band, bandInfo: BANDS[band], why, rep, andN, usedKeys, missKeys, questions, mode, target: M };
  }
  function countOf(low, w) { return low.split(' ' + w + ' ').length - 1; }
  function uniqArr(a) { return Array.from(new Set(a)); }

  // 문장 훈련 채점: 모범 답안과 단어 겹침 정도 (0~1)
  const CONTR = { "i'm": 'i am', "it's": 'it is', "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "i've": 'i have', "i'd": 'i would', "that's": 'that is', "i'll": 'i will', "can't": 'can not', 'cannot': 'can not', "wasn't": 'was not', "isn't": 'is not' };
  const NUMS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
  function norm(s) {
    return tokenize(s).map((t) => CONTR[t] || NUMS[t] || t).join(' ').split(' ').filter(Boolean);
  }
  function similarity(user, drill) {
    const u = norm(user);
    let best = { score: 0, target: drill.en, missing: [] };
    [drill.en].concat(drill.alt || []).forEach((cand) => {
      const c = norm(cand);
      const pool = u.slice();
      let hit = 0; const missing = [];
      c.forEach((w) => { const i = pool.indexOf(w); if (i >= 0) { hit++; pool.splice(i, 1); } else missing.push(w); });
      const prec = u.length ? hit / u.length : 0, rec = c.length ? hit / c.length : 0;
      const f = prec + rec ? (2 * prec * rec) / (prec + rec) : 0;
      if (f > best.score) best = { score: f, target: cand, missing };
    });
    return best;
  }

  window.ENGINE = { analyze, similarity, findErrors, MODES, tokenize };
})();
