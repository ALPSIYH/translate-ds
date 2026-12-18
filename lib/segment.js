/**
 * 页面分段与译文挂载。
 *
 * 设计要点：
 * - 用 TreeWalker 收集文本节点，把文本归到最近的块级祖先，天然得到“最内层块”，
 *   不会把嵌套的 div 重复翻一遍。
 * - 纯 DOM，不依赖 chrome API，可以直接在浏览器测试页里跑断言。
 */
(function (root) {
  'use strict';

  const BLOCK_TAGS = new Set([
    'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'BLOCKQUOTE', 'DD', 'DT', 'FIGCAPTION', 'TD', 'TH',
    'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE', 'SUMMARY', 'CAPTION',
  ]);

  const BLOCK_SELECTOR = [
    'p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'blockquote', 'dd', 'dt', 'figcaption', 'td', 'th',
    'div', 'section', 'article', 'main', 'aside', 'summary', 'caption',
  ].join(',');

  const SKIP_SELECTOR = [
    'pre', 'code', 'kbd', 'samp', 'script', 'style', 'noscript', 'template',
    'textarea', 'input', 'select', 'option', 'button', 'svg', 'math', 'canvas',
    'iframe', 'video', 'audio',
    '[aria-hidden="true"]',
    '[contenteditable="true"]', '[contenteditable=""]', '[data-itds-skip]',
    '.itds-translation', '#itds-pill', '#itds-card',
    // 屏幕阅读器专用 / 视觉隐藏文字
    '.sr-only', '[class*="sr-only" i]', '.visually-hidden', '[class*="visually-hidden" i]',
    '.visuallyhidden', '[class*="visuallyhidden" i]', '.nuxt-route-announcer',
    '[class*="route-announcer" i]', '[class*="screen-reader" i]', '[class*="screenreader" i]',
    // 面包屑、语言切换属于导航外壳
    '.breadcrumbs', '[class*="breadcrumb" i]', '.language-switch',
    // Cookie / 同意弹窗；这类 fixed 浮层被翻译会盖住正文
    '#onetrust-banner-sdk', '#onetrust-consent-sdk', '[id*="onetrust" i]', '[class*="onetrust" i]',
    '#CybotCookiebotDialog', '[id*="cookiebot" i]', '[class*="cookiebot" i]',
    '[id*="cookie-banner" i]', '[class*="cookie-banner" i]',
    '[id*="cookie-consent" i]', '[class*="cookie-consent" i]',
    '[class*="cookie-notice" i]', '[id*="cookie-notice" i]',
    '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]',
  ].join(',');

  /** 统一空白：保留段落内换行，压缩多余空格。 */
  function normalizeText(input) {
    if (!input) return '';
    return String(input)
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function scriptStats(text) {
    const source = String(text || '');
    return {
      han: (source.match(/\p{Script=Han}/gu) || []).length,
      kana: (source.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length,
      hangul: (source.match(/\p{Script=Hangul}/gu) || []).length,
      latin: (source.match(/[A-Za-z]/g) || []).length,
    };
  }

  // 简繁字形集合由 OpenCC 单字映射改为字符列表，保留 Apache-2.0 许可。
  // 详见 THIRD_PARTY_NOTICES.md 和 LICENSES/OpenCC.txt。
  // 只用于 alreadyTranslated 判断“是否已是目标字形”，不做实际转换。
  const SIMPLIFIED_ONLY_CHARS = '万与丑专业丛东丝丢两严丧个丰临为丽举么义乌乐乔习乡书买乱争于亏云亘亚产亩亲亵亸亿仅仆从仑仓仪们价众优伙会伛伞伟传伡伣伤伥伦伧伪伫体余佣佥侠侣侥侦侧侨侩侪侬侭俣俦俨俩俪俫俭债倾偬偻偾偿傤傥傧储傩儿兑兖党兰关兴兹养兽冁内冈册写军农冯冲决况冻净凄准凉减凑凛几凤凫凭凯凶击凿刍划刘则刚创删别刬刭刹刽刾刿剀剂剐剑剥剧劝办务劢动励劲劳势勋勚匀匦匮区医华协单卖占卢卤卧卫却卺厂厅历厉压厌厍厐厕厘厢厣厦厨厩厮县叁参叆叇双发变叙叠台叶号叹叽吁吃后吓吕吗吨听启吴呐呒呓呕呖呗员呙呛呜咏咙咛咝咤咨咸响哑哒哓哔哕哗哙哜哝哟唇唛唝唠唡唢唤啧啬啭啮啯啰啴啸喷喽喾嗫嗳嘘嘤嘱噜嚣团园囱围囵国图圆圣圹场坏块坚坛坜坝坞坟坠垄垅垆垒垦垩垫垭垯垱垲垴埘埙埚堑堕塆墙壮声壳壶壸处备复够头夸夹夺奁奂奋奖奥妆妇妈妩妪妫姗姹娄娅娆娇娈娱娲娴婳婴婵婶媪媭嫒嫔嫱嬷孙学孪宁宝实宠审宪宫宽宾寝对寻导寿将尔尘尝尧尴尸尽层屃屉届属屡屦屿岁岂岖岗岘岚岛岩岭岳岽岿峃峄峡峣峤峥峦峰崂崃崄崭嵘嵚嵝巅巩巯币帅师帏帐帘帜带帧帮帱帻帼幂干并广庄庆床庐庑库应庙庞废庼廪开异弃弑张弥弪弯弹强归当录彟彦彨彻征径徕忆忏忧忾怀态怂怃怄怅怆怜总怼怿恋恒恳恶恸恹恺恻恼恽悦悫悬悭悮悯惊惧惨惩惫惬惭惮惯愠愤愦愿慑慭懑懒懔戆戋戏戗战戬戯户扑托执扩扪扫扬扰抚抛抟抠抡抢护报担拟拢拣拥拦拧拨择挂挚挛挜挝挞挟挠挡挢挣挤挥挦捝捞损捡换捣据掳掴掷掸掺掼揽揾揿搀搁搂搄搅携摄摅摆摇摈摊撄撑撵撷撸撺擜擞攒敌敚敛敩数斋斓斗斩断无旧时旷旸昙昵昼昽显晋晒晓晔晕晖暂暅暧术朴机杀杂权杠条来杨杩杰极构枞枢枣枥枧枨枪枫枭柜柠柽栀栅标栈栉栊栋栌栎栏树栖栗样栾桠桡桢档桤桥桦桧桨桩桪梦梼梾梿检棁棂椁椝椟椠椢椤椫椭椮楼榄榅榇榈榉榝槚槛槟槠横樯樱橥橱橹橼檩欢欤欧歼殁殇残殒殓殚殡殴毁毂毕毙毡毵毶氇气氢氩氲汇汉汤汹沄沟没沣沤沥沦沧沨沩沪泞泪泶泷泸泺泻泼泽泾洁洒洼浃浅浆浇浈浉浊测浍济浏浐浑浒浓浔浕涂涌涚涛涝涞涟涠涡涢涣涤润涧涨涩淀渊渌渍渎渐渑渔渖渗温游湾湿溁溃溅溆溇滗滚滞滟滠满滢滤滥滦滨滩滪潆潇潋潍潜潴澛澜濑濒灏灭灯灵灶灾灿炀炉炖炜炝点炼炽烁烂烃烛烟烦烧烨烩烫烬热焕焖焘煴熏爱爷牍牦牵牺犊状犷犸犹狈狝狞独狭狮狯狰狱狲猃猎猕猡猪猫猬献獭玑玙玚玛玮环现玱玺珐珑珰珲琎琏琐琼瑶瑷瑸璎瓒瓮瓯电画畅畴疖疗疟疠疡疬疭疮疯疱疴痈痉痒痖痨痪痫痴瘅瘆瘗瘘瘪瘫瘾瘿癞癣癫皂皑皱皲盏盐监盖盗盘眍眦眬睁睐睑瞆瞒瞩矫矶矾矿砀码砖砗砚砜砺砻砾础硁硕硖硗硙硚确硵硷碍碛碜碱礼祃祎祢祯祷祸禀禄禅离秃秆种秘积称秽秾稆税稣稳穑穞穷窃窍窎窑窜窝窥窦窭竖竞笃笋笔笕笺笼笾筑筚筛筜筝筹筼签筿简箓箦箧箨箩箪箫篑篓篮篯篱簖籁籴类籼粜粝粤粪粮粽糁糇糍紧絷縆纟纠纡红纣纤纥约级纨纩纪纫纬纭纮纯纰纱纲纳纴纵纶纷纸纹纺纻纼纽纾线绀绁绂练组绅细织终绉绊绋绌绍绎经绐绑绒结绔绕绖绗绘给绚绛络绝绞统绠绡绢绣绤绥绦继绨绩绪绫绬续绮绯绰绱绲绳维绵绶绷绸绹绺绻综绽绾绿缀缁缂缃缄缅缆缇缈缉缊缋缌缍缎缏缐缑缒缓缔缕编缗缘缙缚缛缜缝缞缟缠缡缢缣缤缥缦缧缨缩缪缫缬缭缮缯缰缱缲缳缴缵罂网罗罚罢罴羁羟羡群翘翙翚耢耧耸耻聂聋职聍联聩聪肃肠肤肮肴肾肿胀胁胆胜胧胨胪胫胶脉脍脏脐脑脓脔脚脱脶脸腊腌腘腭腻腼腽腾膑膻臜舆舣舰舱舻艰艳艺节芈芗芜芦苁苇苈苋苌苍苎苏苹范茎茏茑茔茕茧荆荐荙荚荛荜荝荞荟荠荡荣荤荥荦荧荨荩荪荫荬荭荮药莅莱莲莳莴莶获莸莹莺莼萚萝萤营萦萧萨葱蒀蒇蒉蒋蒌蒏蓝蓟蓠蓣蓥蓦蔂蔷蔹蔺蔼蕰蕲蕴薮藓蘖虏虑虚虫虬虮虱虽虾虿蚀蚁蚂蚃蚕蚝蚬蛊蛎蛏蛮蛰蛱蛲蛳蛴蜕蜗蜡蝇蝈蝉蝎蝼蝾螀螨蟏衅衔补衬衮袄袅袆袜袭袯装裆裈裢裣裤裥褛褴襕见观觃规觅视觇览觉觊觋觌觍觎觏觐觑觞触觯訚詟誉誊讠计订讣认讥讦讧讨让讪讫讬训议讯记讱讲讳讴讵讶讷许讹论讻讼讽设访诀证诂诃评诅识诇诈诉诊诋诌词诎诏诐译诒诓诔试诖诗诘诙诚诛诜话诞诟诠诡询诣诤该详诧诨诩诪诫诬语诮误诰诱诲诳说诵诶请诸诹诺读诼诽课诿谀谁谂调谄谅谆谇谈谉谊谋谌谍谎谏谐谑谒谓谔谕谖谗谘谙谚谛谜谝谞谟谠谡谢谣谤谥谦谧谨谩谪谫谬谭谮谯谰谱谲谳谴谵谶豮贝贞负贠贡财责贤败账货质贩贪贫贬购贮贯贰贱贲贳贴贵贶贷贸费贺贻贼贽贾贿赀赁赂赃资赅赆赇赈赉赊赋赌赍赎赏赐赑赒赓赔赕赖赗赘赙赚赛赜赝赞赟赠赡赢赣赪赵赶趋趱趸跃跄跖跞践跶跷跸跹跻踌踪踬踯蹑蹒蹰蹿躏躜躯车轧轨轩轪轫转轭轮软轰轱轲轳轴轵轶轷轸轹轺轻轼载轾轿辀辁辂较辄辅辆辇辈辉辊辋辌辍辎辏辐辑辒输辔辕辖辗辘辙辚辞辟辩辫边辽达迁过迈运还这进远违连迟迩迳迹适选逊递逦逻遗遥邓邝邬邮邹邺邻郁郏郐郑郓郦郧郸酂酝酦酱酽酾酿采释里鉴銮錾钅钆钇针钉钊钋钌钍钎钏钐钑钒钓钔钕钖钗钘钙钚钛钜钝钞钟钠钡钢钣钤钥钦钧钨钩钪钫钬钭钮钯钰钱钲钳钴钵钶钷钸钹钺钻钼钽钾钿铀铁铂铃铄铅铆铇铈铉铊铋铌铍铎铏铐铑铒铓铔铕铖铗铘铙铚铛铜铝铞铟铠铡铢铣铤铥铦铧铨铩铪铫铬铭铮铯铰铱铲铳铴铵银铷铸铹铺铻铼铽链铿销锁锂锃锄锅锆锇锈锉锊锋锌锍锎锏锐锑锒锓锔锕锖锗锘错锚锛锜锝锞锟锠锡锢锣锤锥锦锧锨锩锪锫锬锭键锯锰锱锲锳锴锵锶锷锸锹锺锻锼锽锾锿镀镁镂镃镄镅镆镇镈镉镊镋镌镍镎镏镐镑镒镓镔镕镖镗镘镙镚镛镜镝镞镟镠镡镢镣镤镥镦镧镨镩镪镫镬镭镮镯镰镱镲镳镴镵镶长门闩闪闫闬闭问闯闰闱闲闳间闵闶闷闸闹闺闻闼闽闾闿阀阁阂阃阄阅阆阇阈阉阊阋阌阍阎阏阐阑阒阓阔阕阖阗阘阙阚阛队阳阴阵阶际陆陇陈陉陕陦陧陨险随隐隶隽难雇雏雠雳雾霁霉霡霭靓靔静靥鞑鞒鞯鞲韦韧韨韩韪韫韬韵页顶顷顸项顺须顼顽顾顿颀颁颂颃预颅领颇颈颉颊颋颌颍颎颏颐频颒颓颔颕颖颗题颙颚颛颜额颞颟颠颡颢颣颤颥颦颧风飏飐飑飒飓飔飕飖飗飘飙飚飞飨餍饣饤饥饦饧饨饩饪饫饬饭饮饯饰饱饲饳饴饵饶饷饸饹饺饻饼饽饾饿馀馁馂馃馄馅馆馇馈馉馊馋馌馍馎馏馐馑馒馓馔馕马驭驮驯驰驱驲驳驴驵驶驷驸驹驺驻驼驽驾驿骀骁骂骃骄骅骆骇骈骉骊骋验骍骎骏骐骑骒骓骔骕骖骗骘骙骚骛骜骝骞骟骠骡骢骣骤骥骦骧髅髋髌鬓鬶魇魉鱼鱽鱾鱿鲀鲁鲂鲃鲄鲅鲆鲇鲈鲉鲊鲋鲌鲍鲎鲏鲐鲑鲒鲓鲔鲕鲖鲗鲘鲙鲚鲛鲜鲝鲞鲟鲠鲡鲢鲣鲤鲥鲦鲧鲨鲩鲪鲫鲬鲭鲮鲯鲰鲱鲲鲳鲴鲵鲶鲷鲸鲹鲺鲻鲼鲽鲾鲿鳀鳁鳂鳃鳄鳅鳆鳇鳈鳉鳊鳋鳌鳍鳎鳏鳐鳑鳒鳓鳔鳕鳖鳗鳘鳙鳚鳛鳜鳝鳞鳟鳠鳡鳢鳣鳤鸟鸠鸡鸢鸣鸤鸥鸦鸧鸨鸩鸪鸫鸬鸭鸮鸯鸰鸱鸲鸳鸴鸵鸶鸷鸸鸹鸺鸻鸼鸽鸾鸿鹀鹁鹂鹃鹄鹅鹆鹇鹈鹉鹊鹋鹌鹍鹎鹏鹐鹑鹒鹓鹔鹕鹖鹗鹘鹙鹚鹛鹜鹝鹞鹟鹠鹡鹢鹣鹤鹥鹦鹧鹨鹩鹪鹫鹬鹭鹮鹯鹰鹱鹲鹳鹴鹾麦麸麹麺黄黉黡黩黪黾鼋鼌鼍鼹齐齑齿龀龁龂龃龄龅龆龇龈龉龊龋龌龙龚龛龟鿎鿏鿒鿔';
  const TRADITIONAL_ONLY_CHARS = '丟並乾亂亙亞佇佈佔併來侖侶侷俁係俓俔俠俥俬倀倆倈倉個們倖倫倲偉偑側偵偽傌傑傖傘備傢傭傯傳傴債傷傾僂僅僉僑僕僞僤僥僨僱價儀儁儂億儈儉儎儐儔儕儘償儣優儭儲儷儸儺儻儼兇兌兒兗內兩冊冑冪凈凍凙凜凱別刪剄則剋剎剗剛剝剮剴創剷剾劃劇劉劊劌劍劏劑劚勁勑動務勛勝勞勢勣勩勱勳勵勸勻匭匯匱區協卹卻卽厙厠厤厭厲厴參叄叢吒吳吶呂咼員哯唄唓唸問啓啞啟啢喎喚喪喫喬單喲嗆嗇嗊嗎嗚嗩嗰嗶嗹嘆嘍嘓嘔嘖嘗嘜嘩嘪嘮嘯嘰嘳嘵嘸嘺嘽噁噅噓噚噝噞噠噥噦噯噲噴噸噹嚀嚇嚌嚐嚕嚙嚛嚥嚦嚧嚨嚮嚲嚳嚴嚶嚽囀囁囂囃囅囈囉囌囑囒囪圇國圍園圓圖團圞垻埡埨埬埰執堅堊堖堚堝堯報場塊塋塏塒塗塚塢塤塵塸塹塿墊墜墠墮墰墲墳墶墻墾壇壈壋壎壓壗壘壙壚壜壞壟壠壢壣壩壪壯壺壼壽夠夢夥夾奐奧奩奪奬奮奼妝姍姦娙娛婁婡婦婭媈媧媯媰媼媽嫋嫗嫵嫺嫻嫿嬀嬃嬇嬈嬋嬌嬙嬡嬣嬤嬦嬪嬰嬸嬻孃孄孆孇孋孌孎孫學孻孾孿宮寀寠寢實寧審寫寬寵寶將專尋對導尷屆屍屓屜屢層屨屩屬岡峯峴島峽崍崑崗崙崢崬嵐嵗嵼嵽嵾嶁嶄嶇嶈嶔嶗嶘嶠嶢嶧嶨嶮嶸嶹嶺嶼嶽巊巋巒巔巖巗巘巰巹帥師帳帶幀幃幓幗幘幝幟幣幩幫幬幹幾庫廁廂廄廈廎廕廚廝廞廟廠廡廢廣廧廩廬廳弒弔弳張強彃彄彆彈彌彎彔彙彠彥彫彲彿後徑從徠復徵徹徿恆恥悅悞悵悶悽惡惱惲惻愛愜愨愴愷愻愾慄態慍慘慚慟慣慤慪慫慮慳慶慺慼慾憂憊憐憑憒憖憚憢憤憫憮憲憶憸憹懀懇應懌懍懎懞懟懣懤懨懲懶懷懸懺懼懾戀戇戔戧戩戰戱戲戶拋挩挱挾捨捫捱捲掃掄掆掗掙掚掛採揀揚換揮揯損搖搗搵搶摋摐摑摜摟摯摳摶摺摻撈撊撏撐撓撝撟撣撥撧撫撲撳撻撾撿擁擄擇擊擋擓擔據擟擠擣擫擬擯擰擱擲擴擷擺擻擼擽擾攄攆攋攏攔攖攙攛攜攝攢攣攤攪攬敎敓敗敘敵數斂斃斅斆斕斬斷斸於旂旣昇時晉晛晝暈暉暐暘暢暫曄曆曇曉曊曏曖曠曥曨曬書會朥朧朮東枴柵柺査桱桿梔梖梘梜條梟梲棄棊棖棗棟棡棧棲棶椏椲楇楊楓楨業極榘榦榪榮榲榿構槍槓槤槧槨槫槮槳槶槼樁樂樅樑樓標樞樠樢樣樤樧樫樳樸樹樺樿橈橋機橢橫橯檁檉檔檜檟檢檣檭檮檯檳檵檸檻櫃櫅櫍櫓櫚櫛櫝櫞櫟櫠櫥櫧櫨櫪櫫櫬櫱櫳櫸櫻欄欅欇權欍欏欐欑欒欓欖欘欞欽歎歐歟歡歲歷歸歿殘殞殢殤殨殫殭殮殯殰殲殺殻殼毀毆毊毿氂氈氌氣氫氬氭氳氾汎汙決沒沖況泝洩洶浹浿涇涗涼淒淚淥淨淩淪淵淶淺渙減渢渦測渾湊湋湞湧湯溈準溝溡溫溮溳溼滄滅滌滎滙滬滯滲滷滸滻滾滿漁漊漍漚漢漣漬漲漵漸漿潁潑潔潕潙潚潛潣潤潯潰潷潿澀澅澆澇澐澗澠澤澦澩澫澬澮澱澾濁濃濄濆濕濘濚濛濜濟濤濧濫濰濱濺濼濾濿瀂瀃瀅瀆瀇瀉瀋瀏瀕瀘瀝瀟瀠瀦瀧瀨瀰瀲瀾灃灄灍灑灒灕灘灙灝灡灣灤灧灩災為烏烴無煇煉煒煙煢煥煩煬煱熂熅熉熌熒熓熗熚熡熰熱熲熾燀燁燈燉燒燖燙燜營燦燬燭燴燶燻燼燾爃爄爇爍爐爖爛爥爧爭爲爺爾牀牆牘牽犖犛犞犢犧狀狹狽猌猙猶猻獁獃獄獅獊獎獨獩獪獫獮獰獱獲獵獷獸獺獻獼玀玁珼現琱琺琿瑋瑒瑣瑤瑩瑪瑲瑻瑽璉璊璕璗璝璡璣璦璫璯環璵璸璼璽璾璿瓄瓅瓊瓏瓔瓕瓚瓛甌甕產産甦甯畝畢畫異畵當畼疇疊痙痠痮痾瘂瘋瘍瘓瘞瘡瘧瘮瘱瘲瘺瘻療癆癇癉癐癒癘癟癡癢癤癥癧癩癬癭癮癰癱癲發皁皚皟皰皸皺盃盜盞盡監盤盧盨盪眝眞眥眾睍睏睜睞瞘瞜瞞瞤瞶瞼矇矉矑矓矚矯硃硜硤硨硯碕碙碩碭碸確碼碽磑磚磠磣磧磯磽磾礄礆礎礐礒礙礦礪礫礬礮礱祕祿禍禎禕禡禦禪禮禰禱禿秈稅稈稏稜稟種稱穀穇穌積穎穠穡穢穩穫穭窩窪窮窯窵窶窺竄竅竇竈竊竚竪竱競筆筍筧筴箇箋箏節範築篋篔篘篠篢篤篩篳篸簀簂簍簑簞簡簢簣簫簹簽簾籃籅籋籌籔籙籛籜籟籠籤籩籪籬籮籲粵糉糝糞糧糰糲糴糶糹糺糾紀紂紃約紅紆紇紈紉紋納紐紓純紕紖紗紘紙級紛紜紝紞紟紡紬紮細紱紲紳紵紹紺紼紿絀絁終絃組絅絆絍絎結絕絙絛絝絞絡絢絥給絧絨絪絰統絲絳絶絹絺綀綁綃綄綆綇綈綉綋綌綎綏綐綑經綖綜綝綞綟綠綡綢綣綧綪綫綬維綯綰綱網綳綴綵綸綹綺綻綽綾綿緄緇緊緋緍緑緒緓緔緗緘緙線緝緞緟締緡緣緤緦編緩緬緮緯緰緱緲練緶緷緸緹緻縈縉縊縋縍縎縐縑縕縗縛縝縞縟縣縧縫縬縭縮縯縰縱縲縳縴縵縶縷縸縹縺總績繂繃繅繆繈繏繐繒繓織繕繚繞繟繡繢繨繩繪繫繬繭繮繯繰繳繶繷繸繹繻繼繽繾繿纁纆纇纈纊續纍纏纓纔纕纖纗纘纚纜缽罃罈罌罎罰罵罷羅羆羈羋羣羥羨義羵羶習翫翬翹翽耬耮聖聞聯聰聲聳聵聶職聹聻聽聾肅脅脈脛脣脥脩脫脹腎腖腡腦腪腫腳腸膃膕膚膞膠膢膩膹膽膾膿臉臍臏臗臘臚臟臠臢臥臨臺與興舉舊舘艙艣艤艦艫艱艷芻茲荊莊莖莢莧菕華菴菸萇萊萬萴萵葉葒葝葤葦葯葷蒍蒐蒓蒔蒕蒞蒭蒼蓀蓆蓋蓧蓮蓯蓴蓽蔄蔔蔘蔞蔣蔥蔦蔭蔯蔿蕁蕆蕎蕒蕓蕕蕘蕝蕢蕩蕪蕭蕳蕷蕽薀薆薈薊薌薑薔薘薟薦薩薳薴薵薹薺藍藎藝藥藪藭藶藷藹藺蘀蘄蘆蘇蘊蘋蘚蘞蘟蘢蘭蘺蘿虆虉處虛虜號虧虯蛺蛻蜆蝀蝕蝟蝦蝨蝸螄螞螢螮螻螿蟂蟄蟈蟎蟘蟜蟣蟬蟯蟲蟳蟶蟻蠀蠁蠅蠆蠍蠐蠑蠔蠙蠟蠣蠦蠨蠱蠶蠻蠾衆衊術衕衚衛衝袞裊裏補裝裡製複褌褘褲褳褸褻襀襇襉襏襓襖襗襘襝襠襤襪襬襯襰襲襴襵覈見覎規覓視覘覛覡覥覦親覬覯覲覷覹覺覼覽覿觀觴觶觸訁訂訃計訊訌討訏訐訑訒訓訕訖託記訛訜訝訞訟訢訣訥訨訩訪設許訴訶診註証詀詁詆詊詎詐詑詒詓詔評詖詗詘詛詝詞詠詡詢詣試詩詪詫詬詭詮詰話該詳詵詷詼詿誂誄誅誆誇誋誌認誑誒誕誘誚語誠誡誣誤誥誦誨說誫説誰課誳誴誶誷誹誺誼誾調諂諄談諉請諍諏諑諒諓論諗諛諜諝諞諟諡諢諣諤諥諦諧諫諭諮諯諰諱諲諳諴諶諷諸諺諼諾謀謁謂謄謅謆謉謊謎謏謐謔謖謗謙謚講謝謠謡謨謫謬謭謯謱謳謸謹謾譁譂譅譆證譊譎譏譑譓譖識譙譚譜譞譟譨譫譭譯議譴護譸譽譾讀讅變讋讌讎讒讓讕讖讚讜讞豈豎豐豔豬豵豶貓貗貙貝貞貟負財貢貧貨販貪貫責貯貰貲貳貴貶買貸貺費貼貽貿賀賁賂賃賄賅資賈賊賑賒賓賕賙賚賜賝賞賟賠賡賢賣賤賦賧質賫賬賭賰賴賵賺賻購賽賾贃贄贅贇贈贉贊贋贍贏贐贑贓贔贖贗贚贛贜赬趕趙趨趲跡踐踰踴蹌蹔蹕蹟蹠蹣蹤蹳蹺蹻躂躉躊躋躍躎躑躒躓躕躘躚躝躡躥躦躪軀軉車軋軌軍軏軑軒軔軕軗軛軜軝軟軤軨軫軬軲軷軸軹軺軻軼軾軿較輄輅輇輈載輊輋輒輓輔輕輖輗輛輜輝輞輟輢輥輦輨輩輪輬輮輯輳輶輷輸輻輾輿轀轂轄轅轆轇轉轊轍轎轐轔轗轟轠轡轢轣轤辦辭辮辯農迴逕這連週進遊運過達違遙遜遞遠遡適遱遲遷選遺遼邁還邇邊邏邐郟郵鄆鄉鄒鄔鄖鄟鄧鄩鄭鄰鄲鄳鄴鄶鄺酇酈醃醜醞醟醣醫醬醱醲醶釀釁釃釅釋釐釒釓釔釕釗釘釙釚針釟釣釤釦釧釨釩釲釳釴釵釷釹釺釾釿鈀鈁鈃鈄鈅鈆鈇鈈鈉鈋鈍鈎鈐鈑鈒鈔鈕鈖鈗鈛鈞鈠鈡鈣鈥鈦鈧鈮鈯鈰鈲鈳鈴鈷鈸鈹鈺鈽鈾鈿鉀鉁鉅鉆鉈鉉鉊鉋鉍鉑鉔鉕鉗鉚鉛鉝鉞鉠鉢鉤鉥鉦鉧鉬鉭鉮鉳鉶鉷鉸鉺鉻鉽鉾鉿銀銁銂銃銅銈銊銍銏銑銓銖銘銚銛銜銠銣銥銦銨銩銪銫銬銱銳銶銷銹銻銼鋁鋂鋃鋅鋇鋉鋌鋏鋐鋒鋗鋙鋝鋟鋠鋣鋤鋥鋦鋨鋩鋪鋭鋮鋯鋰鋱鋶鋸鋹鋼錀錁錂錄錆錇錈錏錐錒錕錘錙錚錛錜錝錞錟錠錡錢錤錥錦錨錩錫錮錯録錳錶錸錼錽鍀鍁鍃鍄鍅鍆鍇鍈鍉鍊鍋鍍鍒鍔鍘鍚鍛鍠鍤鍥鍩鍬鍭鍮鍰鍵鍶鍺鍼鍾鎂鎄鎇鎈鎊鎌鎍鎓鎔鎖鎘鎙鎚鎛鎝鎞鎡鎢鎣鎦鎧鎩鎪鎬鎭鎮鎯鎰鎲鎳鎵鎶鎷鎸鎿鏃鏆鏇鏈鏉鏌鏍鏏鏐鏑鏗鏘鏚鏜鏝鏞鏟鏡鏢鏤鏥鏦鏨鏰鏵鏷鏹鏺鏻鏽鏾鐃鐄鐇鐈鐋鐍鐎鐏鐐鐒鐓鐔鐘鐙鐝鐠鐥鐦鐧鐨鐩鐪鐫鐮鐯鐲鐳鐵鐶鐸鐺鐼鐽鐿鑀鑄鑉鑊鑌鑑鑒鑔鑕鑞鑠鑣鑥鑪鑭鑰鑱鑲鑴鑷鑹鑼鑽鑾鑿钁钂長門閂閃閆閈閉開閌閍閎閏閐閑閒間閔閗閘閝閞閡閣閤閥閨閩閫閬閭閱閲閵閶閹閻閼閽閾閿闃闆闇闈闉闊闋闌闍闐闑闒闓闔闕闖關闞闠闡闢闤闥陘陝陞陣陰陳陸陽隉隊階隑隕際隤隨險隮隯隱隴隸隻雋雖雙雛雜雞離難雲電霑霢霣霧霼霽靂靄靆靈靉靚靜靝靦靧靨鞏鞝鞦鞽鞾韁韃韆韉韋韌韍韓韙韚韛韜韝韞韠韻響頁頂頃項順頇須頊頌頍頎頏預頑頒頓頔頗領頜頠頡頤頦頫頭頮頰頲頴頵頷頸頹頻頽顂顃顅顆題額顎顏顒顓顔顗願顙顛類顢顣顥顧顫顬顯顰顱顳顴風颭颮颯颰颱颳颶颷颸颺颻颼颾飀飄飆飈飋飛飠飢飣飥飦飩飪飫飭飯飱飲飴飵飶飼飽飾飿餃餄餅餈餉養餌餎餏餑餒餓餔餕餖餗餘餚餛餜餞餡餦餧館餪餫餬餭餱餳餵餶餷餸餺餼餾餿饁饃饅饈饉饊饋饌饑饒饗饘饜饞饟饠饢馬馭馮馯馱馳馴馹馼駁駃駉駊駎駐駑駒駓駔駕駘駙駚駛駝駞駟駡駢駤駧駩駪駫駭駰駱駶駸駻駼駿騁騂騃騄騅騉騊騌騍騎騏騑騔騖騙騚騜騝騞騟騠騤騧騪騫騭騮騰騱騴騵騶騷騸騻騼騾驀驁驂驃驄驅驊驋驌驍驎驏驓驕驗驙驚驛驟驢驤驥驦驨驪驫骯髏髒體髕髖髮鬆鬍鬖鬚鬠鬢鬥鬧鬨鬩鬮鬱鬹魎魘魚魛魟魢魥魦魨魯魴魵魷魺魽鮀鮁鮃鮄鮅鮆鮈鮊鮋鮍鮎鮐鮑鮒鮓鮚鮜鮝鮞鮟鮠鮡鮣鮤鮦鮪鮫鮭鮮鮯鮰鮳鮵鮶鮸鮺鮿鯀鯁鯄鯆鯇鯉鯊鯒鯔鯕鯖鯗鯛鯝鯞鯡鯢鯤鯧鯨鯪鯫鯬鯰鯱鯴鯶鯷鯻鯽鯾鯿鰁鰂鰃鰆鰈鰉鰊鰋鰌鰍鰏鰐鰑鰒鰓鰕鰛鰜鰟鰠鰣鰤鰥鰦鰧鰨鰩鰫鰭鰮鰱鰲鰳鰵鰶鰷鰹鰺鰻鰼鰽鰾鱀鱂鱄鱅鱆鱇鱈鱉鱊鱒鱔鱖鱗鱘鱚鱝鱟鱠鱢鱣鱤鱧鱨鱭鱮鱯鱲鱷鱸鱺鳥鳧鳩鳬鳲鳳鳴鳶鳷鳼鳽鳾鴀鴃鴅鴆鴇鴉鴐鴒鴔鴕鴗鴛鴜鴝鴞鴟鴣鴥鴦鴨鴮鴯鴰鴲鴳鴴鴷鴻鴽鴿鵁鵂鵃鵊鵏鵐鵑鵒鵓鵚鵜鵝鵟鵠鵡鵧鵩鵪鵫鵬鵮鵯鵰鵲鵷鵾鶄鶇鶉鶊鶌鶒鶓鶖鶗鶘鶚鶠鶡鶥鶦鶩鶪鶬鶭鶯鶰鶱鶲鶴鶹鶺鶻鶼鶿鷀鷁鷂鷄鷅鷉鷊鷐鷓鷔鷖鷗鷙鷚鷟鷣鷤鷥鷦鷨鷩鷫鷭鷯鷲鷳鷴鷷鷸鷹鷺鷽鷿鸂鸇鸊鸋鸌鸏鸑鸕鸗鸘鸚鸛鸝鸞鹵鹹鹺鹼鹽麗麥麨麩麪麫麬麯麲麳麴麵麷麼黃黌點黨黲黴黶黷黽黿鼂鼉鼕鼴齊齋齎齏齒齔齕齗齘齙齜齟齠齡齣齦齧齩齪齬齭齮齯齰齲齴齶齷齼齾龍龎龐龑龓龔龕龜龭龯鿁鿓';
  const SIMPLIFIED_ONLY_SET = new Set(SIMPLIFIED_ONLY_CHARS);
  const TRADITIONAL_ONLY_SET = new Set(TRADITIONAL_ONLY_CHARS);

  function countCharsInSet(text, set) {
    let count = 0;
    for (const ch of String(text || '')) {
      if (set.has(ch)) count += 1;
    }
    return count;
  }

  /**
   * 不能只问“有没有繁体专用字”：没有命中任何差异字，不等于已经是繁体。
   * 简体/繁体专用字都有时按数量取多数，平手则保守地交给模型（返回 false）。
   */
  function isTargetZhVariant(text, stats, target) {
    const simplified = countCharsInSet(text, SIMPLIFIED_ONLY_SET);
    const traditional = countCharsInSet(text, TRADITIONAL_ONLY_SET);
    if (simplified === 0 && traditional === 0) {
      // 通篇都是简繁同形字（如“人工智能”），不存在需要转换的字形。
      return stats.han / Math.max(1, stats.han + stats.latin) > 0.6;
    }
    if (simplified === traditional) return false;
    return target === 'zh-TW' ? traditional > simplified : simplified > traditional;
  }

  /** 这段文字是不是已经是目标语言，不需要再翻。 */
  function alreadyTranslated(text, targetLang = 'zh-CN') {
    const stats = scriptStats(text);
    const lang = String(targetLang || 'zh-CN');

    if (lang === 'zh-TW' || lang === 'zh-CN' || lang.startsWith('zh')) {
      if (stats.han < 2 || stats.kana > 0) return false;
      return isTargetZhVariant(text, stats, lang === 'zh-TW' ? 'zh-TW' : 'zh-CN');
    }
    if (lang === 'en') {
      return stats.latin >= 4 && stats.latin / Math.max(1, stats.latin + stats.han) > 0.85;
    }
    if (lang === 'ja') return stats.kana >= 3;
    if (lang === 'ko') return stats.hangul >= 3;
    return false;
  }

  // checkVisibilityCSS 让 visibility:hidden / collapse 也算隐藏；opacity 不纳入（淡入动画很常见）。
  const VISIBILITY_OPTIONS = { checkVisibilityCSS: true };

  function isClippedOut(style) {
    if (!style) return false;
    const clip = String(style.clip || '');
    if (
      clip &&
      clip !== 'auto' &&
      /rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)/i.test(clip)
    ) {
      return true;
    }
    const clipPath = String(style.clipPath || '');
    if (clipPath && clipPath !== 'none' && /inset\(\s*(?:[5-9]\d|100)%/.test(clipPath)) return true;
    if (style.overflow && style.overflow !== 'visible') {
      const width = Number.parseFloat(style.width);
      const height = Number.parseFloat(style.height);
      if (
        (width <= 1 || height <= 1) &&
        (style.overflowX !== 'visible' || style.overflowY !== 'visible')
      ) {
        return true;
      }
    }
    return false;
  }

  function isVisible(el) {
    if (!el) return false;
    let style = null;
    try {
      style = getComputedStyle(el);
    } catch {
      /* ignore */
    }
    // display:contents 的元素没有自己的盒子，checkVisibility() 会返回 false；
    // 文字实际由父级的盒渲染，应该继续看父级。
    if (style && style.display === 'contents') return isVisible(el.parentElement);
    if (typeof el.checkVisibility === 'function') {
      try {
        if (!el.checkVisibility(VISIBILITY_OPTIONS)) return false;
      } catch {
        if (
          style &&
          (style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.visibility === 'collapse')
        ) {
          return false;
        }
      }
    } else {
      if (
        style &&
        (style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse')
      ) {
        return false;
      }
      if (!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)) return false;
    }
    return !isClippedOut(style);
  }

  function nearestBlock(el, cache, scope) {
    const chain = [];
    let current = el;
    let found = null;

    while (current) {
      if (cache.has(current)) {
        found = cache.get(current);
        break;
      }
      chain.push(current);
      if (BLOCK_TAGS.has(current.tagName)) {
        found = current;
        break;
      }
      if (current === scope) break;
      current = current.parentElement;
    }

    for (const item of chain) cache.set(item, found);
    return found;
  }

  /**
   * 收集当前页面可翻译的块。
   * @returns {{el: HTMLElement, text: string}[]}
   */
  function collectBlocks(scope, options = {}) {
    const doc = scope?.ownerDocument || document;
    const rootEl = scope || doc.body;
    if (!rootEl) return [];

    const targetLang = options.targetLang || 'zh-CN';
    const minChars = options.minChars ?? 2;
    const maxChars = options.maxChars ?? 6000;
    const skipSelector = options.skipSelector || SKIP_SELECTOR;
    const translateChrome = Boolean(options.translateChrome);

    // 站点页头、导航和页脚默认跳过，
    // 强行翻译会撑坏横向菜单和固定页头；文章内部的 header/footer 不受影响。
    const isPageChrome = (el) => {
      if (!el) return false;
      if (el.closest('nav, [role="navigation"]')) return true;
      const top = el.closest(
        'header, [role="banner"], footer, [role="contentinfo"], ' +
          '.site-header, .site-footer, .global-header, .global-footer, .navbar, ' +
          '#site-header, #site-footer',
      );
      if (top && !top.closest('main, article')) return true;
      return false;
    };

    const textParts = new Map();
    const blockCache = new Map();
    const visibilityCache = new WeakMap();

    const push = (block, value) => {
      const list = textParts.get(block);
      if (list) list.push(value);
      else textParts.set(block, [value]);
    };

    const accept = (node) => {
      if (!node || !node.isConnected) return false;
      const parent = node.parentElement;
      if (!parent) return false;
      if (parent.closest(skipSelector)) return false;
      if (!translateChrome && isPageChrome(parent)) return false;
      // 文本节点本身的父级可能是 display:none 的隐藏链接（如 Quarto 的 back-to-top），
      // 即使最近的块级父级 MAIN 是可见的，也不能把这段隐藏文字当成正文。
      let visible = visibilityCache.get(parent);
      if (visible === undefined) {
        visible = isVisible(parent);
        visibilityCache.set(parent, visible);
      }
      return visible;
    };

    const walker = doc.createTreeWalker(
      rootEl,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // 关键：Element 只能 SKIP，不能 REJECT —— REJECT 会连带跳过整棵子树。
            if (node.tagName !== 'BR') return NodeFilter.FILTER_SKIP;
            return accept(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
          }
          if (!node.data || !node.data.trim()) return NodeFilter.FILTER_REJECT;
          return accept(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        },
      },
    );

    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const block = nearestBlock(node.parentElement, blockCache, rootEl);
        if (block) push(block, '\n');
        continue;
      }
      const block = nearestBlock(node.parentElement, blockCache, rootEl);
      if (!block) continue;
      push(block, node.data);
    }

    const picked = [];
    for (const [el, parts] of textParts) {
      if (!el.isConnected) continue;
      if (el.tagName === 'BODY' || el.tagName === 'HTML') continue;
      if (el.hasAttribute('data-itds-done')) continue;
      if (!isVisible(el)) continue;

      const text = normalizeText(parts.join(''));
      if (text.length < minChars || text.length > maxChars) continue;

      const stats = scriptStats(text);
      if (!/\p{L}/u.test(text)) continue;
      const hasCjk = stats.han + stats.kana + stats.hangul > 0;
      if (!hasCjk) {
        if (text.replace(/\s+/g, '').length < 4) continue;
      }
      if (alreadyTranslated(text, targetLang)) continue;

      picked.push({ el, text });
    }

    return picked;
  }

  const HEADING_TAGS = /^H[1-6]$/;
  // flex/grid 会把 a、span 也 blockify，计算样式不能用来判断“这是不是文本行内内容”。
  const mounted = new WeakMap();
  const INLINE_TAGS = new Set([
    'A', 'SPAN', 'EM', 'STRONG', 'B', 'I', 'U', 'S', 'SMALL', 'MARK', 'CODE',
    'SUP', 'SUB', 'LABEL', 'TIME', 'ABBR', 'CITE', 'Q', 'BR', 'IMG', 'SVG',
  ]);

  /**
   * 导航链接常常是 display:block 的 a；译文如果接在 a 后面，仍会被挤到下一行。
   * 当整块文本恰好都来自一个行内元素（典型：nav li > a、brand > a）时，译文就放进这个 a。
   */
  function findInlineHost(block, sourceText) {
    const source = normalizeText(sourceText || '');
    if (!source) return null;
    const candidates = [
      ...block.querySelectorAll('a, span, strong, em, b, i, time, cite, label'),
    ].filter((el) => !el.classList.contains('itds-translation'));
    return (
      candidates.find(
        (el) => normalizeText(el.textContent) === source && !el.querySelector('.itds-translation'),
      ) || null
    );
  }

  function appendInlineAtEnd(host, node) {
    const direct = [...host.childNodes]
      .reverse()
      .find((child) => child.nodeType === 3 && child.textContent.trim());
    if (direct && direct.nextSibling) direct.parentNode.insertBefore(node, direct.nextSibling);
    else host.appendChild(node);
  }

  /** 导航、页头、页脚里的短文本，译文跟在原文后面更自然，不要换行变成小卡片。 */
  function isInlineUiBlock(block, value) {
    if (HEADING_TAGS.test(block.tagName)) return false;
    const chrome = block.closest(
      'nav, [role="navigation"], header, [role="banner"], footer, [role="contentinfo"]',
    );
    if (!chrome) return false;
    // 文章内部的 header/footer 仍按正文排；只有页面外壳才做 inline 处理。
    if (chrome.closest('main, article')) return false;
    return value.length <= 80;
  }

  /**
   * 容器里如果“直接文本 + 子块”（常见于带子列表的 li、带署名的 blockquote），
   * 译文要插在第一块子块之前，不能落在子块后面。
   */
  function findInsideInsertionPoint(block) {
    let hasInline = false;
    for (const child of block.childNodes) {
      if (child.nodeType === 3) {
        if (child.textContent.trim()) hasInline = true;
        continue;
      }
      if (child.nodeType !== 1) continue;
      if (child.classList?.contains('itds-translation')) continue;
      if (INLINE_TAGS.has(child.tagName.toUpperCase())) {
        hasInline = true;
        continue;
      }
      const display = getComputedStyle(child).display;
      if (/^(block|flex|grid|list-item|table|flow-root)/.test(display)) {
        if (hasInline) return child;
      } else {
        hasInline = true;
      }
    }
    return null;
  }

  /**
   * 把译文插进原文块内部：这样译文和原段落共用同一个外边距、缩进和文字方向，
   * 不会额外制造一个 flex/grid 子项，也不会让原段落和译文之间隔着一个段落间距。
   * 只有原文块自己就是 flex/grid 容器、而它的父级是普通流时，才退回到兄弟节点。
   */
  function mountTranslation(block, text, options = {}) {
    if (!block || !block.isConnected) return null;
    const value = String(text || '').trim();
    if (!value) return null;

    const doc = block.ownerDocument;
    const parent = block.parentElement;
    const parentStyle = parent ? getComputedStyle(parent) : null;
    const parentLayout = Boolean(parentStyle && /(flex|grid)/.test(parentStyle.display));
    const blockStyle = getComputedStyle(block);
    const blockLayout = /(flex|grid)/.test(blockStyle.display);
    const isHeading = HEADING_TAGS.test(block.tagName);
    const isQuote = block.tagName === 'BLOCKQUOTE';
    const isTable = block.matches('td, th, caption');
    const inlineUi = isInlineUiBlock(block, value);
    const inlineHost = inlineUi ? findInlineHost(block, options.sourceText) : null;
    const after = blockLayout && !parentLayout && !inlineUi;

    // 同一块重复挂载时更新旧节点，避免出现两条译文。
    let existing = mounted.get(block);
    if (existing && !existing.isConnected) existing = null;
    if (!existing) {
      existing =
        (block.nextElementSibling && block.nextElementSibling.classList?.contains('itds-translation')
          ? block.nextElementSibling
          : null) ||
        [...block.children].find((child) => child.classList?.contains('itds-translation'));
    }
    if (existing) {
      mounted.set(block, existing);
      existing.textContent = value;
      existing.classList.toggle('itds-inline', inlineUi);
      existing.classList.toggle('itds-after', after);
      existing.classList.toggle('itds-table', isTable);
      existing.classList.toggle(
        'itds-compact',
        !inlineUi && !value.includes('\n') && value.length <= 36,
      );
      if (isHeading || isQuote) {
        const base = parseFloat(parentStyle?.fontSize || '') || 16;
        existing.style.setProperty('--itds-base-font', `${base}px`);
        existing.style.setProperty('--itds-font-family', parentStyle?.fontFamily || 'inherit');
      }
      block.setAttribute('data-itds-done', '1');
      return existing;
    }

    const node = doc.createElement(after ? 'div' : 'span');
    node.className = 'itds-translation';
    node.setAttribute('data-itds', '1');
    node.setAttribute('dir', 'auto');
    if (options.lang) node.setAttribute('lang', options.lang);
    node.textContent = value;
    node.classList.toggle('itds-inline', inlineUi);
    node.classList.toggle('itds-after', after);
    node.classList.toggle('itds-table', isTable);
    node.classList.toggle('itds-compact', !inlineUi && !value.includes('\n') && value.length <= 36);

    if (!after) {
      // 标题、引用块的译文不应该继承标题字号 / 斜体 / 展示字体。
      if (isHeading || isQuote) {
        const base = parseFloat(parentStyle?.fontSize || '') || 16;
        node.style.setProperty('--itds-base-font', `${base}px`);
        node.style.setProperty('--itds-font-family', parentStyle?.fontFamily || 'inherit');
      }

      if (blockLayout && !inlineUi) {
        if (blockStyle.display.includes('grid')) {
          node.style.gridColumn = '1 / -1';
        } else if (!String(blockStyle.flexDirection || 'row').startsWith('column')) {
          node.style.flexBasis = '100%';
          node.style.flexShrink = '0';
        }
      }

      if (inlineHost) {
        appendInlineAtEnd(inlineHost, node);
      } else {
        const before = findInsideInsertionPoint(block);
        if (before) block.insertBefore(node, before);
        else block.appendChild(node);
      }
    } else {
      // 原文块自身是 flex/grid、父级是普通流时，译文作为下一行兄弟节点；
      // 补上原文的左/右缩进，避免译文贴到父容器左边缘。
      const rtl = blockStyle.direction === 'rtl';
      const inset =
        (parseFloat(rtl ? blockStyle.marginRight : blockStyle.marginLeft) || 0) +
        (parseFloat(rtl ? blockStyle.borderRightWidth : blockStyle.borderLeftWidth) || 0) +
        (parseFloat(rtl ? blockStyle.paddingRight : blockStyle.paddingLeft) || 0);
      if (inset > 0.5) {
        const px = `${Math.round(inset)}px`;
        if (rtl) node.style.setProperty('margin-right', px, 'important');
        else node.style.setProperty('margin-left', px, 'important');
        node.style.setProperty('max-width', `calc(100% - ${Math.round(inset)}px)`, 'important');
      }
      block.insertAdjacentElement('afterend', node);
    }

    mounted.set(block, node);
    block.setAttribute('data-itds-done', '1');
    return node;
  }

  /** 移除页面上所有译文，恢复原始状态。 */
  function removeTranslations(doc = document) {
    doc.querySelectorAll('.itds-translation[data-itds]').forEach((node) => node.remove());
    doc.querySelectorAll('[data-itds-done]').forEach((node) => node.removeAttribute('data-itds-done'));
  }

  /** 按段数和字符数切批，保证单个请求不会太大。 */
  function makeBatches(items, options = {}) {
    const maxSegments = options.maxSegments || 8;
    const maxChars = options.maxChars || 1800;
    const batches = [];
    let current = [];
    let chars = 0;

    for (const item of items) {
      const size = String(item.text || '').length;
      if (size > maxChars) {
        if (current.length) {
          batches.push(current);
          current = [];
          chars = 0;
        }
        batches.push([item]);
        continue;
      }
      if (current.length > 0 && (current.length >= maxSegments || chars + size > maxChars)) {
        batches.push(current);
        current = [];
        chars = 0;
      }
      current.push(item);
      chars += size;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  root.ITDS = {
    BLOCK_SELECTOR,
    SKIP_SELECTOR,
    normalizeText,
    scriptStats,
    alreadyTranslated,
    collectBlocks,
    mountTranslation,
    removeTranslations,
    makeBatches,
  };
})(globalThis);
