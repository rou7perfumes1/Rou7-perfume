/**
 * perfume-i18n.js
 * Comprehensive bilingual (Arabic <-> English) perfume translation engine for Rou7 Perfume.
 * Translates descriptions, olfactory pyramids (top/heart/base notes), accords, and metadata.
 */
(() => {
  // ── 1. Official Catalog High-Fidelity Translations ─────────────────────────
  const KNOWN_PERFUMES = {
    // 1. Blue Diamond Aqua
    'da81db46-af51-49ae-8de8-7560beb12b5d': {
      name_ar: 'بلو دايموند اكوا',
      name_en: 'Blue Diamond Aqua',
      desc_ar: 'رحلة خيالية ساحرة تأخذك إلى شواطئ جزيرة غنّاء تنبض بذكريات منعشة، تتدفق على حواسك كأمواج هادئة تفيض بعبير البرغموت الغامض. يهب نسيم عليل يمزج انتعاش الحمضيات بنفحات البحر النقية، بينما يتصاعد المسك الدافئ في قلب العطر، محاطاً بنغمات الباتشولي الحسي ولمسات الزعفران المترفة مع عمق البخور الفاخر، ليمنحك حضوراً آسراً يفيض بالمشاعر والأناقة.',
      desc_en: 'A wonderful fantasy journey to the shores of an island lush with refreshing memories, flowing on your senses like wild waves of the mysterious scent of bergamot. A refreshing breeze blows, mixing the freshness of citruses with the scent of the sea. The strong and warm musk rises in this fragrance, wrapped in the sensual notes of deep patchouli, the soft tones of the warmth of saffron, and the intense intensity of incense, which propels the fragrance to an emotive height.',
      top_notes_ar: 'برغموت، نوتات بحرية، زعفران',
      top_notes_en: 'Bergamot, Sea Notes, Saffron',
      middle_notes_ar: 'إكليل الجبل (روزماري)، يلانج يلانج، حمضيات',
      middle_notes_en: 'Rosemary, Ylang-Ylang, Citrus',
      base_notes_ar: 'بخور فاخر، مسك دافئ، باتشولي',
      base_notes_en: 'Incense, Musk, Patchouli'
    },
    // 2. Pink Diamond Sakura
    '87f7e3c3-7263-4212-8cde-c13ac928e4b1': {
      name_ar: 'بينك دايموند ساكورا',
      name_en: 'Pink Diamond Sakura',
      desc_ar: 'تجسيدٌ نقيّ لكل معاني الجمال... كجوهرة ثمينة تخطف الأنظار وتأسر القلوب برقة وفيض من المشاعر. تتناغم بتلات الورد المخملية مع قوة خشب الصندل الدافئ، وتتعانق زهور البرتقال المنعشة مع زنابق الوادي لتنساب في تناغم هادئ وفاتن. يدعوك بينك دايموند ساكورا إلى رحلة ساحرة عبر أمواج عطرية فاخرة تفيض بالأنوثة والرقي.',
      desc_en: 'It is a description of all beauty... like a precious jewel that catches the eye and steals the heart with love and kindness. Delicate rose petals encapsulate the power of sandalwood, and between the bark and the flowers, there is a group of notes supported by a fresh introduction of orange blossom embracing lilies that swings on a sedate. Pink Diamond perfume invites you to join him on a journey through luxurious aromatic waves.',
      top_notes_ar: 'فاوانيا، زهر البرتقال، يوسفي',
      top_notes_en: 'Peony, Orange Blossom, Mandarin',
      middle_notes_ar: 'ورد مخملي، زنبق، زهر الكرز (ساكورا)',
      middle_notes_en: 'Rose, Lily, Cherry Blossom',
      base_notes_ar: 'خشب الصندل، مسك أبيض، عنبر دافئ',
      base_notes_en: 'Sandalwood, White Musk, Amber'
    },
    // 3. Nude Coral Diamond
    'd6973def-50dd-4e75-8005-8ee22eb23872': {
      name_ar: 'نود كورال دايموند',
      name_en: 'Nude Coral Diamond',
      desc_ar: 'يتألق نود كورال دايموند كنغمة مضيئة في سيمفونية الغروب الساحرة. يرقص البرغموت المنعش مع نفحات الزعفران الثمين، وتتعانق زهور البرتقال مع لمسة حالمة من جوز الهند، بينما يكتمل هذا الإبداع العطري الفاخر بدفء الكشميران والفانيليا ليصنع بصمة عطرية تدوم طويلاً.',
      desc_en: 'Nude Coral Diamond takes center stage as the luminous note of a sunset’s symphony. Bergamot dances with saffron, joined by orange blossom and coconut, while the warmth of cashmeran and vanilla completes the aromatic masterpiece.',
      top_notes_ar: 'برغموت منعش، تفاح، زعفران',
      top_notes_en: 'Bergamot, Apple, Saffron',
      middle_notes_ar: 'زهر البرتقال، جوز الهند، خشب الغاياك',
      middle_notes_en: 'Orange Blossom, Coconut, Guaiac Wood',
      base_notes_ar: 'فانيليا ناعمة، عنبر، كشميران دافئ',
      base_notes_en: 'Vanilla, Amber, Cashmeran'
    },
    // 4. Greek Tobacco
    '7dbf55ce-89bc-4a7b-a0e4-2057974a2c78': {
      name_ar: 'جريك توباكو',
      name_en: 'Greek Tobacco',
      desc_ar: 'في عالم العطور الراقية، يتألق جريك توباكو كتحفة فنية تجمع بين أريج الزهور الساحرة وغموض التبغ اليوناني الفاخر. يتدفق عبير الفاوانيا الرقيق كنسيم حلو دافئ تمتزج معه نغمات المسك العميق، ليجسد عطراً ينبض بالجاذبية والفخامة في آنٍ واحد، ويأسر القلوب بسحره الاستثنائي.',
      desc_en: 'In the world of perfumes, Greek Tobacco perfume shines as a masterpiece that combines the fragrance of flowers with the mystery of luxurious Greek Tobacco. The delicate scent of peony flows like a sweet breeze, with deep musk tones, a fragrance that embodies beauty and luxury at the same time, sparkling brilliantly and captivating hearts with its unique charm.',
      top_notes_ar: 'نرجس، ليتشي، ورد',
      top_notes_en: 'Narcissus, Lychee, Rose',
      middle_notes_ar: 'مشمش، زهر البرتقال، سوسن',
      middle_notes_en: 'Apricot, Orange Flower, Iris',
      base_notes_ar: 'تبغ يوناني فاخر، مسك عميق، فاوانيا',
      base_notes_en: 'Greek Tobacco, Musk, Peony'
    },
    // 5. Spanish Tobacco
    'a44cc91d-55ca-4a3c-aa1c-e1f8b791155f': {
      name_ar: 'سبانش توباكو',
      name_en: 'Spanish Tobacco',
      desc_ar: 'من اللحظة الأولى التي ينطلق فيها عطر سبانش توباكو، يفوح شذاه المميز بنفحات الزعفران الفاخر وحبوب التونكا، ممتزجاً بنعومة مع العنبر الدافئ وأوراق التبغ الإسباني، لتتوج هذا الأثر العطري الرائع رقة أزهار الياسمين والأخشاب العطرية النبيلة.',
      desc_en: 'From the moment the Spanish Tobacco perfume soars high, its distinctive fragrance spreads with the enveloped notes of saffron and tonka, blending delicately with amber and tobacco, and finally embraced by the delicateness of jasmine flowers and woods to create a wonderful aromatic effect.',
      top_notes_ar: 'نوتات مائية منعشة، زعفران، حبوب التونكا',
      top_notes_en: 'Aquatic Notes, Saffron, Tonka bean',
      middle_notes_ar: 'كاكاو غني، عنبر دافئ، تبغ إسباني فاخر',
      middle_notes_en: 'Cocoa, Amber, Spanish tobacco',
      base_notes_ar: 'سوسن مخملي، أخشاب عطرية نبيلة',
      base_notes_en: 'Iris, Woody notes'
    },
    // 6. Black Diamond Incense
    '8b27644c-e280-422d-9574-bd5d3c99b72d': {
      name_ar: 'بلاك دايموند انسنس',
      name_en: 'Black Diamond Incense',
      desc_ar: 'تجربة عطرية لا مثيل لها مع عطر بلاك دايموند إنسنس، حيث يبرز العود الملكي بكامل قوته وجاذبيته في عبير ثمين من الجلود والأخشاب النبيلة التي تستحضر كل فخامة الشرق وأسراره. عطر يتحدى حواسك بتناغم بارع بين رقي الجلود الفاخرة والنغمات المائية المنعشة، تلتقي مع شذى البخور الغامض في مزيج يجمع بين أصالة الشرق وحداثة الغرب، ليعبر عن ذوقك الرفيع وحضورك الاستثنائي.',
      desc_en: 'We are all unique, but differences define us, just like aromatic notes, we play our roles and when we unite - together we create a beautiful scent that represents us all. An unparalleled aromatic experience with Black Diamond perfume, Oud shows all its strength and attractiveness in a precious scent of leather and woods that evokes all the luxury and mystery of the East. A fragrance that challenges your senses, as it masterfully weaves between soft and strong leather and refreshing aquatic notes. These unique ingredients converge with mysterious scents of incense, in a wonderful combination that combines East and West. We invite you to an enriching experience of the most beautiful luxurious scents of oud to touch your luxurious taste.',
      top_notes_ar: 'نوتات مائية، خشب البتولا، كشمش أسود',
      top_notes_en: 'Aquatic Notes, Birch, Black Currant',
      middle_notes_ar: 'بخور شرقي فاخر، خشب الصندل، فانيليا ناعمة',
      middle_notes_en: 'Incense, Sandalwood, Vanilla',
      base_notes_ar: 'عنبر دافئ، جلود فاخرة، دخان معتق، عود ملكي',
      base_notes_en: 'Amber, Leather, Smoke, Oud'
    },
    // 7. Purple Heart Diamond
    '384fa452-fb65-4aa4-abe9-a85894d1eaa4': {
      name_ar: 'بيربل هارت دايموند',
      name_en: 'Purple Heart Diamond',
      desc_ar: 'يجسد عطر بيربل هارت دايموند الشغف والأناقة في أبهى صورها... سيمفونية عطرية ساحرة يتعانق فيها زهر البرتقال المنعش والكمثرى مع رقة الياسمين والفلفل الوردي، لتتوج بتناغم عميق من خشب الكشمير وخشب الأرز الدافئ والباتشولي الفاخر. عطر مفعم بأنوثة جريئة وساحرة، ينسج هالة آسرة توقظ الأحلام وتأسر الحواس أينما حللت.',
      desc_en: 'Purple Heart Diamond embodies passion and elegance in its purest form. A symphony where fresh orange blossom and pear converse with tender jasmine and pink pepper, culminating in a deep harmony of cashmere wood, cedar, and patchouli. A fragrance infused with the spirit of bold femininity; it weaves a spell of captivating allure that awakens dreams and enchants the senses.',
      top_notes_ar: 'زهر البرتقال، كمثرى، فانيليا ناعمة',
      top_notes_en: 'Orange Blossom, Pear, Vanilla',
      middle_notes_ar: 'فلفل وردي، ياسمين، لوز',
      middle_notes_en: 'Pink Pepper, Jasmine, Almond',
      base_notes_ar: 'خشب الكشمير، خشب الأرز، باتشولي فاخر',
      base_notes_en: 'Cashmere Wood, Cedarwood, Patchouli'
    }
  };

  // ── 2. Comprehensive Bilingual Olfactory Notes Dictionary ──────────────────
  const NOTES_EN_TO_AR = {
    // Citrus & Fruits
    'bergamot': 'برغموت',
    'citrus': 'حمضيات',
    'citruses': 'حمضيات منعشة',
    'mandarin': 'يوسفي',
    'lemon': 'ليمون',
    'lime': 'لايم',
    'grapefruit': 'جريب فروت',
    'apple': 'تفاح',
    'peach': 'خوخ',
    'apricot': 'مشمش',
    'lychee': 'ليتشي',
    'pear': 'كمثرى',
    'black currant': 'كشمش أسود',
    'coconut': 'جوز الهند',
    'red fruits': 'فواكه حمراء',
    'berries': 'توت مشكل',
    'fig': 'تين',
    'plum': 'برقوق',
    'pineapple': 'أناناس',
    'passion fruit': 'باشن فروت',
    'mango': 'مانجو',

    // Floral
    'rose': 'ورد',
    'peony': 'فاوانيا',
    'jasmine': 'ياسمين',
    'orange blossom': 'زهر البرتقال',
    'orange flower': 'زهر البرتقال',
    'neroli': 'نيرولي',
    'lily': 'زنبق',
    'lily of the valley': 'زنبق الوادي',
    'cherry blossom': 'زهر الكرز (ساكورا)',
    'sakura': 'زهر الكرز (ساكورا)',
    'iris': 'سوسن',
    'narcissus': 'نرجس',
    'ylang-ylang': 'يلانج يلانج',
    'tuberose': 'مسك الروم',
    'gardenia': 'غاردينيا',
    'magnolia': 'ماغنوليا',
    'violet': 'بنفسج',
    'lavender': 'لافندر (خزامى)',
    'heliotrope': 'هليوتروب',
    'osmanthus': 'أوسمانثوس',
    'white flowers': 'زهور بيضاء',
    'white floral': 'زهور بيضاء',

    // Spices
    'spices': 'توابل عطرية',
    'refreshing spices': 'توابل منعشة',
    'fresh spices': 'توابل منعشة',
    'warm spices': 'توابل دافئة',
    'oriental spices': 'توابل شرقية',
    'spicy notes': 'نوتات تابلية حارة',
    'pepper': 'فلفل',
    'saffron': 'زعفران',
    'cardamom': 'هيل',
    'pink pepper': 'فلفل وردي',
    'black pepper': 'فلفل أسود',
    'cinnamon': 'قرفة',
    'ginger': 'زنجبيل',
    'nutmeg': 'جوزة الطيب',
    'clove': 'قرنفل',
    'cloves': 'قرنفل',
    'anise': 'يانسون',
    'star anise': 'يانسون نجمي',
    'coriander': 'كزبرة',

    // Woods & Resins
    'sandalwood': 'خشب الصندل',
    'cedarwood': 'خشب الأرز',
    'cedar': 'خشب الأرز',
    'oud': 'عود ملكي',
    'agarwood': 'خشب العود',
    'guaiac wood': 'خشب الغاياك',
    'birch': 'خشب البتولا',
    'cashmeran': 'كشميران',
    'patchouli': 'باتشولي',
    'vetiver': 'نجيل الهند (فيتيفر)',
    'cypress': 'سرو',
    'woody notes': 'أخشاب عطرية',
    'woods': 'أخشاب',

    // Balsamic & Resins
    'amber': 'عنبر دافئ',
    'ambergris': 'عنبر الحوت',
    'incense': 'بخور فاخر',
    'frankincense': 'لبان الذكر',
    'myrrh': 'مر',
    'benzoin': 'جاوي (بنزوين)',
    'labdanum': 'لادن',
    'elemi': 'إليمي',

    // Gourmand & Sweet
    'vanilla': 'فانيليا ناعمة',
    'tonka bean': 'حبوب التونكا',
    'tonka': 'تونكا',
    'cocoa': 'كاكاو',
    'chocolate': 'شوكولاتة',
    'caramel': 'كراميل',
    'honey': 'عسل نقي',
    'coffee': 'قهوة',
    'praline': 'برالين',
    'almond': 'لوز',

    // Tobacco & Leather & Musk
    'tobacco': 'تبغ فاخر',
    'greek tobacco': 'تبغ يوناني',
    'spanish tobacco': 'تبغ إسباني',
    'leather': 'جلود فاخرة',
    'suede': 'جلد سويدي مخملي',
    'smoke': 'دخان معتق',
    'musk': 'مسك',
    'white musk': 'مسك أبيض',

    // Herbs & Green & Marine
    'rosemary': 'إكليل الجبل (روزماري)',
    'mint': 'نعناع',
    'basil': 'ريحان',
    'sage': 'ميرمية',
    'clary sage': 'ميرمية كلاري',
    'aquatic notes': 'نوتات مائية',
    'sea notes': 'نوتات بحرية',
    'marine notes': 'نوتات بحرية',
    'green notes': 'نوتات خضراء',
    'ozonic notes': 'نوتات أوزونية',
    'cherry': 'كرز حلو',
    'black cherry': 'كرز أسود فاخر',
    'sour cherry': 'كرز بري حامض',
    'cherry liqueur': 'ليكور الكرز المسكر',
    'liqueur': 'ليكور عطري',
    'peru balsam': 'بلسم بيرو العطري',
    'balsam': 'بلسم عطري',
    'cognac': 'كونياك',
    'rum': 'روم فاخر',
    'tea': 'شاي',
    'black tea': 'شاي أسود',
    'green tea': 'شاي أخضر',
    'ambroxan': 'أمبروكسان',
    'ambrox': 'أمبروكسان',
    'geranium': 'إبرة الراعي (جيرانيوم)',
    'sichuan pepper': 'فلفل سيتشوان',
    'calabrian bergamot': 'برغموت كالابريا',
    'oakmoss': 'طحلب السنديان (أوكموس)',
    'iso e super': 'آيزو إي سوبر',
    'aldehydes': 'ألدهيدات',
    'aldehyde': 'ألدهيدات',
    'petitgrain': 'بيتي غران',
    'tobacco leaf': 'أوراق التبغ',
    'tobacco blossom': 'زهر التبغ',
    'cacao': 'كاكاو فاخر',
    'dried fruits': 'فواكه مجففة',
    'amberwood': 'خشب العنبر',
    'hedione': 'هيديون',
    'fir resin': 'راتنج التنوب',
    'fir': 'شجر التنوب',
    'sugar': 'سكر مكرمل',
    'citruses': 'حمضيات منعشة',
    'citrus': 'حمضيات منعشة',
    'elemi resin': 'راتنج الإليمي',
    'provencal lavender': 'لافندر بروفانس',
    'french lavender': 'لافندر فرنسي',
    'bourbon vanilla': 'فانيليا بوربون',
    'madagascar vanilla': 'فانيليا مدغشقر',
    'haitian vetiver': 'فيتيفر هايتي',
    'virginian cedar': 'أرز فيرجينيا',
    'atlas cedar': 'أرز الأطلس',
    'mysore sandalwood': 'صندل ميسور',
    'damask rose': 'ورد جوري دمشقي',
    'taif rose': 'ورد طائفي',
    'bulgarian rose': 'ورد بلغاري',
    'turkish rose': 'ورد تركي',
    'may rose': 'ورد ماي',
    'sambac jasmine': 'ياسمين سامباك',
    'grandiflorum jasmine': 'ياسمين فاخر',
    'orange blossom': 'زهر البرتقال',
    'neroli': 'نيرولي',
    'heliotrope': 'هيليوتروب',
    'lily-of-the-valley': 'زنبق الوادي',
    'lily of the valley': 'زنبق الوادي',
    'black currant': 'كشمش أسود',
    'cassis': 'كاسيس',
    'raspberry': 'توت العليق',
    'blackberry': 'توت أسود',
    'strawberry': 'فراولة',
    'pineapple': 'أناناس',
    'bitter almond': 'لوز مر',
    'birch tar': 'قطران البتولا',
    'olibanum': 'لبان الذكر',
    'cistus': 'قستوس',
    'animalic notes': 'نوتات عنبرية حيوانية',
    'solar notes': 'نوتات شمسية دافئة',
    'powdery notes': 'نوتات بودرية ناعمة',
    'mineral notes': 'نوتات معدنية',
    'citron': 'سيترون',
    'sicilian orange': 'برتقال صقلي',
    'calabrian bergamot': 'برغموت كالابريا',
    'sicilian lemon': 'ليمون صقلي',
    'ambrox': 'أمبروكس'
  };

  const EXTRA_AR_TO_EN = {
    'لافندر': 'Lavender',
    'لافندر (خزامى)': 'Lavender',
    'لافندر خزامى': 'Lavender',
    'خزامى': 'Lavender',
    'سيترون': 'Citron',
    'برتقال صقلي': 'Sicilian Orange',
    'ليمون صقلي': 'Sicilian Lemon',
    'برغموت كالابريا': 'Calabrian Bergamot',
    'برغموت منعش': 'Fresh Bergamot',
    'لبان': 'Frankincense',
    'لبان الذكر': 'Frankincense',
    'لبان شرقي': 'Oriental Frankincense',
    'بخور فاخر': 'Incense',
    'زهور بيضاء': 'White Floral',
    'توابل دافئة': 'Warm Spices',
    'توابل عطرية': 'Aromatic Spices',
    'توابل منعشة': 'Fresh Spices',
    'أخشاب عطرية': 'Aromatic Woods',
    'عنبر دافئ': 'Warm Amber',
    'عنبر الحوت': 'Ambergris',
    'مسك فاخر': 'Fine Musk',
    'مسك أبيض': 'White Musk',
    'فانيليا ناعمة': 'Vanilla',
    'جلود فاخرة': 'Leather',
    'عود ملكي': 'Royal Oud',
    'خشب الصندل': 'Sandalwood',
    'خشب الأرز': 'Cedarwood',
    'خشب الغاياك': 'Guaiac Wood',
    'خشب العنبر': 'Amberwood',
    'خشب البتولا': 'Birchwood',
    'زهر البرتقال': 'Orange Blossom',
    'زهر الكرز': 'Cherry Blossom',
    'زهر الكرز (ساكورا)': 'Cherry Blossom',
    'زهر الكرز ساكورا': 'Cherry Blossom',
    'شجر التنوب': 'Fir',
    'فلفل وردي': 'Pink Pepper',
    'تبغ فاخر': 'Tobacco',
    'تبغ يوناني': 'Greek Tobacco',
    'تبغ إسباني': 'Spanish Tobacco',
    'طحلب السنديان': 'Oakmoss',
    'طحلب السنديان (أوكموس)': 'Oakmoss',
    'نوتات بحرية': 'Marine Notes',
    'نوتات مائية': 'Aquatic Notes',
    'حمضيات منعشة': 'Fresh Citruses',
    'حبوب التونكا': 'Tonka Bean',
    'كشمش أسود': 'Black Currant',
    'ورد تركي': 'Turkish Rose',
    'كرز حلو': 'Sweet Cherry',
    'سكر مكرمل': 'Caramelized Sugar',
    'دخان معتق': 'Aged Smoke',
    'جلد سويدي مخملي': 'Suede',
    'روم فاخر': 'Rum',
    'نجيل الهند (فيتيفر)': 'Vetiver',
    'أمبروكسان نقي': 'Ambroxan',
    'شاي أسود صيني': 'Chinese Black Tea',
    'زنجبيل نيجيري': 'Nigerian Ginger',
    'قرفة سيلانية': 'Ceylon Cinnamon'
  };

  // Reverse mapping (Arabic to English)
  const NOTES_AR_TO_EN = {};
  for (const [en, ar] of Object.entries(NOTES_EN_TO_AR)) {
    const labelEn = en.charAt(0).toUpperCase() + en.slice(1);
    const cleanAr = ar.replace(/[\(\)]/g, '').trim();
    const baseAr = ar.replace(/\s*\([^)]*\)/g, '').trim();
    NOTES_AR_TO_EN[ar.toLowerCase()] = labelEn;
    NOTES_AR_TO_EN[cleanAr.toLowerCase()] = labelEn;
    if (baseAr) NOTES_AR_TO_EN[baseAr.toLowerCase()] = labelEn;
  }
  for (const [ar, en] of Object.entries(EXTRA_AR_TO_EN)) {
    NOTES_AR_TO_EN[ar.toLowerCase()] = en;
  }
  // Both maps are final from here on: build their entry lists once, not on every lookup.
  const NOTES_EN_TO_AR_ENTRIES = Object.entries(NOTES_EN_TO_AR);
  const NOTES_AR_TO_EN_ENTRIES = Object.entries(NOTES_AR_TO_EN);

  // ── 3. Helper: Normalize lookup strings ──────────────────────────────────────
  function normKey(str) {
    if (!str) return '';
    return String(str).toLowerCase().trim().replace(/[\u064B-\u065F]/g, '');
  }

  // ── 4. Main Translation Functions ──────────────────────────────────────────

  /**
   * Translates a comma/semicolon separated list of perfume notes
   */
  // translateNotes is pure (fixed dictionaries), and the store re-renders the same notes often.
  const translateNotesCache = new Map();
  function translateNotes(notesStr, targetLang = 'ar') {
    if (!notesStr || typeof notesStr !== 'string') return '';
    const cacheKey = `${targetLang}\u0000${notesStr}`;
    if (translateNotesCache.has(cacheKey)) return translateNotesCache.get(cacheKey);
    const result = translateNotesUncached(notesStr, targetLang);
    if (translateNotesCache.size > 2000) translateNotesCache.clear();
    translateNotesCache.set(cacheKey, result);
    return result;
  }

  function translateNotesUncached(notesStr, targetLang) {
    // Normalize and split by commas, semicolons, newlines, and 'and' / '&'
    const normalized = notesStr
      .replace(/\s+(?:and|&)\s+/gi, ', ')
      .replace(/^(?:and\s+)?(?:top|head|middle|heart|base|bottom)\s+notes?\s*(?:is|are|:)?\s*/gi, '')
      .replace(/[.;]+$/, '');

    const rawParts = normalized.split(/[,،؛;\n]+/).map(s => s.trim().replace(/^[-*•\d\.\)\]]+\s*/, '')).filter(Boolean);
    if (!rawParts.length) return '';

    if (targetLang === 'ar') {
      const translated = rawParts.map(part => {
        const clean = part.replace(/^Image\s*\d+:?/i, '').replace(/[\[\]\(\)]/g, '').trim();
        const lower = clean.toLowerCase();
        if (NOTES_EN_TO_AR[lower]) return NOTES_EN_TO_AR[lower];
        // Singular / plural fallback (e.g. 'citruses' -> 'citrus')
        if (lower.endsWith('s') && NOTES_EN_TO_AR[lower.slice(0, -1)]) return NOTES_EN_TO_AR[lower.slice(0, -1)];
        // Partial matching for combined terms e.g. "Spanish tobacco"
        for (const [en, ar] of NOTES_EN_TO_AR_ENTRIES) {
          if (lower === en || lower.includes(en)) return ar;
        }
        return clean;
      });
      // Deduplicate notes while preserving order
      const unique = [];
      translated.forEach(t => {
        if (t && !unique.includes(t)) unique.push(t);
      });
      return unique.join('، ');
    } else {
      const translated = rawParts.map(part => {
        const clean = part.replace(/^Image\s*\d+:?/i, '').replace(/[\[\]\(\)]/g, '').trim();
        const lower = clean.toLowerCase();
        if (NOTES_AR_TO_EN[lower]) return NOTES_AR_TO_EN[lower];
        for (const [ar, en] of NOTES_AR_TO_EN_ENTRIES) {
          if (lower === ar || lower.includes(ar)) return en;
        }
        return clean;
      });
      const unique = [];
      translated.forEach(t => {
        if (t && !unique.includes(t)) unique.push(t);
      });
      return unique.join(', ');
    }
  }

  /**
   * Translates a perfume description text between AR and EN
   */
  function matchesDescriptionLanguage(text, lang) {
    return lang === 'ar' ? /[\u0600-\u06FF]/.test(text) : /[a-z]/i.test(text) && !/[\u0600-\u06FF]/.test(text);
  }

  function translateDesc(descText, targetLang = 'ar', productId = '', productName = '') {
    if (!descText && !productId && !productName) return '';
    const raw = String(descText || '').trim();
    if (raw && matchesDescriptionLanguage(raw, targetLang)) return raw;

    // 1. Direct Match against KNOWN_PERFUMES catalog by ID
    if (!raw && productId && KNOWN_PERFUMES[productId]) {
      const item = KNOWN_PERFUMES[productId];
      return targetLang === 'ar' ? item.desc_ar : item.desc_en;
    }

    // 2. Direct Match by name or partial keyword
    if (!raw && productName) {
      const pNorm = normKey(productName);
      for (const item of Object.values(KNOWN_PERFUMES)) {
        if (normKey(item.name_ar) === pNorm || normKey(item.name_en) === pNorm || pNorm.includes(normKey(item.name_en)) || pNorm.includes(normKey(item.name_ar))) {
          return targetLang === 'ar' ? item.desc_ar : item.desc_en;
        }
      }
      // Keyword fallback for well-known fragrances
      if (pNorm.includes('purple') || pNorm.includes('بيربل') || pNorm.includes('heart') || pNorm.includes('هارت')) {
        const item = KNOWN_PERFUMES['384fa452-fb65-4aa4-abe9-a85894d1eaa4'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('blue') || pNorm.includes('بلو') || pNorm.includes('aqua') || pNorm.includes('اكوا')) {
        const item = KNOWN_PERFUMES['da81db46-af51-49ae-8de8-7560beb12b5d'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('sakura') || pNorm.includes('ساكورا') || pNorm.includes('pink') || pNorm.includes('بينك')) {
        const item = KNOWN_PERFUMES['87f7e3c3-7263-4212-8cde-c13ac928e4b1'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('nude') || pNorm.includes('نود') || pNorm.includes('coral') || pNorm.includes('كورال')) {
        const item = KNOWN_PERFUMES['d6973def-50dd-4e75-8005-8ee22eb23872'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('greek') || pNorm.includes('جريك')) {
        const item = KNOWN_PERFUMES['7dbf55ce-89bc-4a7b-a0e4-2057974a2c78'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('spanish') || pNorm.includes('سبانش')) {
        const item = KNOWN_PERFUMES['a44cc91d-55ca-4a3c-aa1c-e1f8b791155f'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
      if (pNorm.includes('incense') || pNorm.includes('انسنس') || (pNorm.includes('black') && pNorm.includes('diamond')) || pNorm.includes('بلاك')) {
        const item = KNOWN_PERFUMES['8b27644c-e280-422d-9574-bd5d3c99b72d'];
        if (item) return targetLang === 'ar' ? item.desc_ar : item.desc_en;
      }
    }

    // 3. Use the bilingual catalog only for the original description.
    if (raw) {
      for (const item of Object.values(KNOWN_PERFUMES)) {
        if (raw === item.desc_en || raw === item.desc_ar) {
          return targetLang === 'ar' ? item.desc_ar : item.desc_en;
        }
      }
    }

    // 4. Fallback phrase dictionary for dynamic translations
    const PHRASE_PAIRS = [
      ['Purple Heart Diamond embodies passion and elegance in its purest form', 'يجسد عطر بيربل هارت دايموند الشغف والأناقة في أبهى صورها'],
      ['A symphony where orange blossom converses with jasmine', 'سيمفونية عطرية ساحرة يتعانق فيها زهر البرتقال مع رقة الياسمين'],
      ['culminating in a deep harmony of cashmere wood, cedar, and patchouli', 'لتتوج بتناغم عميق من خشب الكشمير وخشب الأرز والباتشولي الفاخر'],
      ['A fragrance infused with the spirit of bold femininity', 'عطر مفعم بأنوثة جريئة وساحرة'],
      ['it weaves a spell of captivating allure that awakens dreams and enchants the senses', 'ينسج هالة آسرة توقظ الأحلام وتأسر الحواس'],
      ['A wonderful fantasy journey to the shores of an island', 'رحلة خيالية ساحرة تأخذك إلى شواطئ جزيرة غنّاء'],
      ['lush with refreshing memories', 'تنبض بذكريات منعشة'],
      ['flowing on your senses like wild waves', 'تتدفق على حواسك كأمواج هادئة'],
      ['mysterious scent of bergamot', 'عبير البرغموت الغامض'],
      ['A refreshing breeze blows, mixing the freshness of citruses with the scent of the sea', 'يهب نسيم عليل يمزج انتعاش الحمضيات بنفحات البحر النقية'],
      ['The strong and warm musk rises in this fragrance', 'يتصاعد المسك الدافئ في قلب هذا العطر'],
      ['wrapped in the sensual notes of deep patchouli', 'محاطاً بنغمات الباتشولي الحسي ولمسات الزعفران'],
      ['the soft tones of the warmth of saffron', 'لمسات الزعفران المترفة'],
      ['the intense intensity of incense', 'عمق البخور الفاخر'],
      ['propels the fragrance to an emotive height', 'يمنحك حضوراً آسراً يفيض بالمشاعر والأناقة'],
      ['It is a description of all beauty', 'تجسيدٌ نقيّ لكل معاني الجمال'],
      ['like a precious jewel that catches the eye and steals the heart', 'كجوهرة ثمينة تخطف الأنظار وتأسر القلوب'],
      ['with love and kindness', 'برقة وفيض من المشاعر'],
      ['Delicate rose petals encapsulate the power of sandalwood', 'تتناغم بتلات الورد المخملية مع قوة خشب الصندل الدافئ'],
      ['between the bark and the flowers', 'بين عبير الأزهار والأخشاب العطرية'],
      ['fresh introduction of orange blossom embracing lilies', 'زهور البرتقال المنعشة تتعانق مع زنابق الوادي'],
      ['invites you to join him on a journey through luxurious aromatic waves', 'يدعوك إلى رحلة ساحرة عبر أمواج عطرية فاخرة'],
      ['takes center stage as the luminous note of a sunset’s symphony', 'يتألق كنغمة مضيئة في سيمفونية الغروب الساحرة'],
      ['Bergamot dances with saffron, joined by orange blossom and coconut', 'يرقص البرغموت المنعش مع نفحات الزعفران الثمين وزهور البرتقال وجوز الهند'],
      ['warmth of cashmeran and vanilla completes the aromatic masterpiece', 'دفء الكشميران والفانيليا يكمل هذا الإبداع العطري'],
      ['In the world of perfumes', 'في عالم العطور الراقية'],
      ['shines as a masterpiece that combines', 'يتألق كتحفة فنية تجمع بين'],
      ['fragrance of flowers with the mystery of luxurious', 'أريج الزهور الساحرة وغموض'],
      ['delicate scent of peony flows like a sweet breeze', 'عبير الفاوانيا الرقيق يتدفق كنسيم حلو دافئ'],
      ['deep musk tones', 'نغمات المسك العميق'],
      ['embodies beauty and luxury at the same time', 'يجسد الجاذبية والفخامة في آنٍ واحد'],
      ['sparkling brilliantly and captivating hearts with its unique charm', 'يأسر القلوب بسحره الاستثنائي'],
      ['From the moment the Spanish Tobacco perfume soars high', 'من اللحظة الأولى التي ينطلق فيها عطر سبانش توباكو'],
      ['its distinctive fragrance spreads with the enveloped notes of saffron and tonka', 'يفوح شذاه المميز بنفحات الزعفران الفاخر وحبوب التونكا'],
      ['blending delicately with amber and tobacco', 'ممتزجاً بنعومة مع العنبر الدافئ وأوراق التبغ'],
      ['delicateness of jasmine flowers and woods to create a wonderful aromatic effect', 'أزهار الياسمين والأخشاب العطرية النبيلة تصنع أثراً ساحراً'],
      ['An unparalleled aromatic experience', 'تجربة عطرية لا مثيل لها'],
      ['Oud shows all its strength and attractiveness', 'يبرز العود الملكي بكامل قوته وجاذبيته'],
      ['precious scent of leather and woods that evokes all the luxury and mystery of the East', 'عبير ثمين من الجلود والأخشاب النبيلة يستحضر فخامة الشرق وأسراره'],
      ['A fragrance that challenges your senses', 'عطر يتحدى حواسك بتناغم بارع'],
      ['soft and strong leather and refreshing aquatic notes', 'رقي الجلود الفاخرة والنغمات المائية المنعشة'],
      ['mysterious scents of incense', 'شذى البخور الغامض'],
      ['combines East and West', 'يجمع بين أصالة الشرق وحداثة الغرب'],
      ['An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression', 'عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة'],
      ['عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة', 'An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression']
    ];

    let result = raw;
    if (targetLang === 'ar') {
      // If it's already mostly Arabic, return it
      if (/[\u0600-\u06FF]/.test(raw) && !/[a-zA-Z]{15,}/.test(raw)) return raw;
      PHRASE_PAIRS.forEach(([en, ar]) => {
        result = result.replace(new RegExp(en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ar);
      });
    } else {
      // Target English: If already mostly English, return it
      if (!/[\u0600-\u06FF]/.test(raw)) return raw;
      PHRASE_PAIRS.forEach(([en, ar]) => {
        result = result.replace(new RegExp(ar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), en);
      });
    }

    return result || raw;
  }

  /**
   * Returns a complete localized view of a product object based on targetLang ('ar' or 'en')
   */
  function getLocalizedProduct(product, targetLang = 'ar') {
    if (!product) return {};

    let meta = {};
    const notes = typeof product.notes === 'string' ? product.notes.trim() : '';
    const packedNotes = notes.startsWith('{') || notes.startsWith('[');
    if (packedNotes) {
      try { meta = JSON.parse(notes) || {}; } catch (_) {}
    }

    const isAr = targetLang === 'ar';
    const prodId = String(product.id || '');
    let known = KNOWN_PERFUMES[prodId] || null;
    if (!known && (product.name || product.latin)) {
      const searchKey = `${product.name || ''} ${product.latin || ''}`.toLowerCase();
      if (searchKey.includes('purple') || searchKey.includes('بيربل') || searchKey.includes('heart') || searchKey.includes('هارت')) {
        known = KNOWN_PERFUMES['384fa452-fb65-4aa4-abe9-a85894d1eaa4'];
      } else if (searchKey.includes('blue') || searchKey.includes('بلو') || searchKey.includes('aqua') || searchKey.includes('اكوا')) {
        known = KNOWN_PERFUMES['da81db46-af51-49ae-8de8-7560beb12b5d'];
      } else if (searchKey.includes('sakura') || searchKey.includes('ساكورا') || searchKey.includes('pink') || searchKey.includes('بينك')) {
        known = KNOWN_PERFUMES['87f7e3c3-7263-4212-8cde-c13ac928e4b1'];
      } else if (searchKey.includes('nude') || searchKey.includes('نود') || searchKey.includes('coral') || searchKey.includes('كورال')) {
        known = KNOWN_PERFUMES['d6973def-50dd-4e75-8005-8ee22eb23872'];
      } else if (searchKey.includes('greek') || searchKey.includes('جريك')) {
        known = KNOWN_PERFUMES['7dbf55ce-89bc-4a7b-a0e4-2057974a2c78'];
      } else if (searchKey.includes('spanish') || searchKey.includes('سبانش')) {
        known = KNOWN_PERFUMES['a44cc91d-55ca-4a3c-aa1c-e1f8b791155f'];
      } else if (searchKey.includes('incense') || searchKey.includes('انسنس') || searchKey.includes('black') || searchKey.includes('بلاك')) {
        known = KNOWN_PERFUMES['8b27644c-e280-422d-9574-bd5d3c99b72d'];
      }
    }

    // 1. Name & Latin
    const name = isAr
      ? (product.name || (known ? known.name_ar : 'عطر رُوح'))
      : (product.latin || (known ? known.name_en : product.name));
    const sub = isAr
      ? (product.latin || (known ? known.name_en : ''))
      : '';

    function sanitizeLocalizedNotesStr(str) {
      if (!str || isAr || !/[\u0600-\u06FF]/.test(str)) return str;
      return translateNotes(str, 'en');
    }

    function localizedNotes(key) {
      const raw = product[key] ?? meta[key];
      const storedTranslation = meta[`${key}_${targetLang}`];
      if (raw) {
        const res = raw === meta[key] && storedTranslation ? storedTranslation : translateNotes(raw, targetLang);
        return sanitizeLocalizedNotesStr(res);
      }
      if (typeof raw === 'string' || Object.hasOwn(meta, key)) return '';
      return sanitizeLocalizedNotesStr(storedTranslation || known?.[`${key}_${targetLang}`] || '');
    }

    const savedDescription = String(meta.desc ?? (packedNotes ? '' : notes)).trim();
    const localizedDescription = meta[`desc_${targetLang}`];
    const validLocalizedDesc = localizedDescription && matchesDescriptionLanguage(localizedDescription, targetLang)
      ? localizedDescription
      : '';
    let desc = savedDescription && matchesDescriptionLanguage(savedDescription, targetLang)
      ? savedDescription
      : (validLocalizedDesc || (savedDescription ? translateDesc(savedDescription, targetLang) : known?.[`desc_${targetLang}`]));
    if (!isAr && (!desc || /[\u0600-\u06FF]/.test(desc))) {
      const topEn = localizedNotes('top_notes');
      const midEn = localizedNotes('middle_notes');
      const baseEn = localizedNotes('base_notes');
      const parts = [];
      if (topEn) parts.push(`opening with ${topEn}`);
      if (midEn) parts.push(`unfolding into ${midEn}`);
      if (baseEn) parts.push(`resting on ${baseEn}`);
      desc = parts.length
        ? `An exquisite luxury fragrance ${parts.join(', ')}.`
        : (known?.desc_en || 'An exquisite luxury fragrance crafted to leave a lasting impression.');
    }

    // 4. Accords
    const rawAccords = product.accords || meta.accords || '';
    const accords = isAr ? translateNotes(rawAccords, 'ar') : translateNotes(rawAccords, 'en');

    return {
      name,
      sub,
      desc: desc || (isAr ? 'عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة.' : 'An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression.'),
      top_notes: localizedNotes('top_notes'),
      middle_notes: localizedNotes('middle_notes'),
      base_notes: localizedNotes('base_notes'),
      accords,
      raw_meta: meta
    };
  }

  // ── 5. Built-in Luxury Fragrance Encyclopedia & Intelligent Scent Engine ──────
  const FAMOUS_ENCYCLOPEDIA = [
    {
      keys: ['sauvage', 'سوفاج', 'سافاج'],
      brand_en: 'Dior',
      brand_ar: 'ديور',
      name_en: 'Sauvage',
      name_ar: 'سوفاج',
      category: 'men',
      top_notes: 'برغموت كالابريا، فلفل سيتشوان',
      middle_notes: 'فلفل وردي، لافندر، نجيل الهند، باتشولي، إبرة الراعي',
      base_notes: 'أمبروكسان فاخر، خشب الأرز، لابدانيوم',
      main_accord: 'fresh',
      accords: ['منعش', 'تابلي حار', 'حمضيات', 'عنبري', 'أروماتك'],
      longevity: '5',
      sillage: '4',
      desc: 'عطر رجالي أيقوني يجسد الانتعاش البري والجاذبية المطلقة، يفتتح بنفحات منعشة من برغموت كالابريا مع لمسة فلفل حار، ويرتكز على قاعدة أمبروكسان وأخشاب الأرز الفاخرة.'
    },
    {
      keys: ['aventus', 'افينتوس', 'أفينتوس'],
      brand_en: 'Creed',
      brand_ar: 'كريد',
      name_en: 'Aventus',
      name_ar: 'أفينتوس',
      category: 'men',
      top_notes: 'أناناس مدخن، برغموت، كشمش أسود، تفاح فرنسي',
      middle_notes: 'خشب البتولا، باتشولي، ياسمين مغربي، ورد',
      base_notes: 'مسك فاخر، طحلب البلوط، دهن العنبر، فانيليا',
      main_accord: 'fruity',
      accords: ['فاكهي', 'دخاني', 'خشبي', 'حمضيات', 'جلدي'],
      longevity: '5',
      sillage: '4',
      desc: 'عطر القوة والنجاح الملكي، يمزج بين حلاوة الأناناس وانتعاش البرغموت مع عمق خشب البتولا الدخاني والمسك الفاخر.'
    },
    {
      keys: ['baccarat-rouge', 'baccarat-rouge-540', 'باكارا روج', 'بكرات روج'],
      brand_en: 'Maison Francis Kurkdjian',
      brand_ar: 'ميزون فرانسيس كوركدجيان',
      name_en: 'Baccarat Rouge 540',
      name_ar: 'باكارا روج 540',
      category: 'unisex',
      top_notes: 'زعفران أحمر، ياسمين غردينيا',
      middle_notes: 'خشب العنبر، دهن العنبر الدافئ',
      base_notes: 'صمغ التنوب، خشب الأرز الأطلسي',
      main_accord: 'amber',
      accords: ['عنبري', 'خشبي', 'تابلي دافئ', 'زهري أبيض', 'أروماتك'],
      longevity: '5',
      sillage: '5',
      desc: 'تحفة عطرية كيميائية تفيض بالسحر والفخامة، ينساب فيها عبير الزعفران والعنبر الخشبي ليترك أثراً بلورياً ساحراً لا يُمحى.'
    },
    {
      keys: ['bleu-de-chanel', 'بلو دو شانيل', 'بلو دي شانيل', 'بلو شانيل'],
      brand_en: 'Chanel',
      brand_ar: 'شانيل',
      name_en: 'Bleu de Chanel',
      name_ar: 'بلو دي شانيل',
      category: 'men',
      top_notes: 'جريب فروت، ليمون منعش، نعناع، فلفل وردي',
      middle_notes: 'زنجبيل، جوزة الطيب، ياسمين، بخور',
      base_notes: 'بخور شرقي، نجيل الهند، خشب الأرز، خشب الصندل، باتشولي',
      main_accord: 'citrus',
      accords: ['حمضيات', 'أروماتك', 'خشبي', 'تابلي دافئ', 'مدخن'],
      longevity: '4',
      sillage: '3',
      desc: 'قصيدة للأناقة والحرية الرجالية، توليفة أروماتية خشبية تجمع بين انتعاش الحمضيات وجاذبية البخور والأخشاب النبيلة.'
    },
    {
      keys: ['oud-wood', 'عود وود', 'توم فورد عود وود'],
      brand_en: 'Tom Ford',
      brand_ar: 'توم فورد',
      name_en: 'Oud Wood',
      name_ar: 'عود وود',
      category: 'unisex',
      top_notes: 'هيل، فلفل سيتشوان، خشب الورد البرازيلي',
      middle_notes: 'خشب العود النادر، خشب الصندل، نجيل الهند',
      base_notes: 'فول التونكا، فانيليا، عنبر كهرماني',
      main_accord: 'woody',
      accords: ['خشبي', 'عود', 'تابلي دافئ', 'بلسمي', 'أروماتك'],
      longevity: '4',
      sillage: '3',
      desc: 'رائحة العود الغامض في أنقى وأرقى تجلياته، محاطاً بدفء الهيل وخشب الصندل والفانيليا ليمنح حضوراً أرستقراطياً مهيباً.'
    },
    {
      keys: ['tobacco-vanille', 'توباكو فانيل', 'توباكو فانيليا'],
      brand_en: 'Tom Ford',
      brand_ar: 'توم فورد',
      name_en: 'Tobacco Vanille',
      name_ar: 'توباكو فانيل',
      category: 'unisex',
      top_notes: 'أوراق التبغ الإنجليزي، توابل دافئة',
      middle_notes: 'فانيليا ناعمة، كاكاو، فول التونكا، زهر التبغ',
      base_notes: 'فواكه مجففة، أخشاب دافئة معتقة',
      main_accord: 'vanilla',
      accords: ['فانيليا', 'تبغ', 'حلو', 'تابلي دافئ', 'كاكاو'],
      longevity: '5',
      sillage: '5',
      desc: 'أجواء النوادي اللندنية العريقة في زجاجة، دفء التبغ المترف الممتزج مع حلاوة الفانيليا والكاكاو والفواكه المجففة.'
    },
    {
      keys: ['lost-cherry', 'لوست شيري'],
      brand_en: 'Tom Ford',
      brand_ar: 'توم فورد',
      name_en: 'Lost Cherry',
      name_ar: 'لوست شيري',
      category: 'unisex',
      top_notes: 'كرز أسود، لوز مر، مشروب الليكور الفاخر',
      middle_notes: 'كرز حامض، برقوق، ورد تركي، ياسمين سمباك',
      base_notes: 'حبوب التونكا، فانيليا مدغشقر، قرفة، خشب الصندل، أرز',
      main_accord: 'fruity',
      accords: ['كرز', 'حلو', 'لوز', 'جوزي', 'فاكهي', 'فانيليا'],
      longevity: '4',
      sillage: '3',
      desc: 'رحلة حسية مثيرة ومغرية، تفوح بنضوج الكرز الأسود المغمور في سحر اللوز والفانيليا والتوابل الفاخرة.'
    },
    {
      keys: ['angels-share', 'angel-share', 'انجلز شير', 'أنجلز شير'],
      brand_en: 'Kilian',
      brand_ar: 'كيليان',
      name_en: "Angels' Share",
      name_ar: "أنجلز شير",
      category: 'unisex',
      top_notes: 'كونياك فاخر معتق',
      middle_notes: 'قرفة سيلانية، حبوب التونكا، خشب البلوط',
      base_notes: 'فانيليا، حلوى البرالين، خشب الصندل',
      main_accord: 'amber',
      accords: ['تابلي دافئ', 'حلو', 'فانيليا', 'خشبي', 'قرفة'],
      longevity: '5',
      sillage: '4',
      desc: 'مستوحى من إرث الكونياك الفرنسي العريق، تحفة تابلية سكرية تجمع دفء القرفة وحلاوة البرالين وخشب البلوط الفاخر.'
    },
    {
      keys: ['black-phantom', 'بلاك فانتوم'],
      brand_en: 'Kilian',
      brand_ar: 'كيليان',
      name_en: 'Black Phantom',
      name_ar: 'بلاك فانتوم',
      category: 'unisex',
      top_notes: 'مشروب الرم، قصب السكر',
      middle_notes: 'شوكولاتة داكنة، قهوة سوداء، كراميل، لوز',
      base_notes: 'خشب الصندل، الهيليوتروب، نجيل الهند',
      main_accord: 'gourmand',
      accords: ['حلو', 'شوكولاتة', 'قهوة', 'كراميل', 'تابلي دافئ'],
      longevity: '5',
      sillage: '4',
      desc: 'تجسيد للغموض الجريء والجاذبية الداكنة بنفحات القهوة الإثيوبية والشوكولاتة والكراميل الذائب مع خشب الصندل.'
    },
    {
      keys: ['libre', 'ysl-libre', 'ليبر'],
      brand_en: 'Yves Saint Laurent',
      brand_ar: 'إيف سان لوران',
      name_en: 'Libre',
      name_ar: 'ليبر',
      category: 'women',
      top_notes: 'لافندر فرنسي، يوسفي، كشمش أسود',
      middle_notes: 'زهر البرتقال المغربي، ياسمين، لافندر',
      base_notes: 'فانيليا مدغشقر، مسك أبيض، خشب الأرز، عنبر',
      main_accord: 'floral',
      accords: ['زهري أبيض', 'حمضيات', 'لافندر', 'فانيليا', 'حلو'],
      longevity: '5',
      sillage: '4',
      desc: 'عطر الحرية والأنوثة الجريئة، يدمج بين نعومة زهر البرتقال المغربي وفخامة اللافندر الفرنسي مع قاعدة فانيليا ساحرة.'
    },
    {
      keys: ['y-eau-de-parfum', 'ysl-y', 'واي إيف سان لوران', 'عطر واي'],
      brand_en: 'Yves Saint Laurent',
      brand_ar: 'إيف سان لوران',
      name_en: 'Y Eau de Parfum',
      name_ar: 'واي أو دو بارفان',
      category: 'men',
      top_notes: 'تفاح أخضر، زنجبيل طازج، برغموت',
      middle_notes: 'مريمية، توت العرعر، إبرة الراعي',
      base_notes: 'خشب العنبر، فول التونكا، أرز، لبان شرقي',
      main_accord: 'fresh',
      accords: ['أروماتك', 'خشبي', 'فاكهي', 'منعش', 'تابلي دافئ'],
      longevity: '5',
      sillage: '4',
      desc: 'عطر الشاب الطموح العصري، يجمع بين حدة التفاح والزنجبيل المنعش وقوة الأخشاب العنبرية العميقة.'
    },
    {
      keys: ['ultra-male', 'الترا ميل', 'ألترا ميل'],
      brand_en: 'Jean Paul Gaultier',
      brand_ar: 'جان بول غوتييه',
      name_en: 'Ultra Male',
      name_ar: 'ألترا ميل',
      category: 'men',
      top_notes: 'كمثرى حلوة، لافندر، نعناع منعش، برغموت، ليمون',
      middle_notes: 'قرفة حارة، مريمية، كراوية',
      base_notes: 'فانيليا سوداء مكثفة، عنبر، خشب الأرز، باتشولي',
      main_accord: 'sweet',
      accords: ['حلو', 'فانيليا', 'فاكهي', 'أروماتك', 'تابلي دافئ'],
      longevity: '5',
      sillage: '5',
      desc: 'سلاح الإغواء الليلي الذي لا يُقاوم، حلاوة الكمثرى الناضجة والفانيليا السوداء مع نفحات القرفة والنعناع.'
    },
    {
      keys: ['le-male-elixir', 'لو ميل إكسير', 'لو مال إكسير'],
      brand_en: 'Jean Paul Gaultier',
      brand_ar: 'جان بول غوتييه',
      name_en: 'Le Male Elixir',
      name_ar: 'لو ميل إكسير',
      category: 'men',
      top_notes: 'لافندر ناعم، نعناع منعش',
      middle_notes: 'فانيليا دافئة، راتنج البنزوين',
      base_notes: 'عسل نقي، حبوب التونكا، تبغ فاخر',
      main_accord: 'sweet',
      accords: ['فانيليا', 'حلو', 'عسل', 'عنبري', 'أروماتك', 'تبغ'],
      longevity: '5',
      sillage: '5',
      desc: 'إكسير ناري آسر يحرق الحواس، يتدفق بدفء العسل والتبغ والفانيليا ليعلن عن حضور رجولي مهيب لا يُنسى.'
    },
    {
      keys: ['erba-pura', 'اربى بورا', 'إربا بورا'],
      brand_en: 'Xerjoff',
      brand_ar: 'زيرجوف',
      name_en: 'Erba Pura',
      name_ar: 'إربا بورا',
      category: 'unisex',
      top_notes: 'برتقال صقلي، برغموت كالابريا، ليمون صقلي',
      middle_notes: 'سلة فواكه متوسطية نضرة',
      base_notes: 'مسك أبيض فاخر، فانيليا مدغشقر، عنبر دافئ',
      main_accord: 'fruity',
      accords: ['فاكهي', 'حمضيات', 'حلو', 'مسكي', 'فانيليا'],
      longevity: '5',
      sillage: '5',
      desc: 'سيمفونية من الفواكه المتوسطية المنعشة والمسك الأبيض النقي، عطر يخطف الأنفاس بفوحانه وثباته الأسطوري.'
    },
    {
      keys: ['naxos', 'ناكسوس'],
      brand_en: 'Xerjoff',
      brand_ar: 'زيرجوف',
      name_en: 'Naxos',
      name_ar: 'ناكسوس',
      category: 'unisex',
      top_notes: 'لافندر، برغموت، ليمون صقلي',
      middle_notes: 'عسل جبلي، قرفة، كشميران، ياسمين سمباك',
      base_notes: 'أوراق التبغ الفاخر، حبوب التونكا، فانيليا',
      main_accord: 'sweet',
      accords: ['حلو', 'عسل', 'تبغ', 'تابلي دافئ', 'لافندر', 'حمضيات'],
      longevity: '5',
      sillage: '5',
      desc: 'تحفة صقلية خالدة تكرم التراث الإيطالي بنفحات العسل الذهبي والتبغ الأرستقراطي مع انتعاش الحمضيات.'
    },
    {
      keys: ['layton', 'لايتون'],
      brand_en: 'Parfums de Marly',
      brand_ar: 'بارفيومز دي مارلي',
      name_en: 'Layton',
      name_ar: 'لايتون',
      category: 'unisex',
      top_notes: 'تفاح مقرمش، لافندر، برغموت، يوسفي',
      middle_notes: 'إبرة الراعي، بنفسج، ياسمين',
      base_notes: 'فانيليا بوربون، هيل، خشب الصندل، فلفل، باتشولي',
      main_accord: 'spicy',
      accords: ['تابلي دافئ', 'فانيليا', 'أروماتك', 'فاكهي', 'خشبي'],
      longevity: '5',
      sillage: '4',
      desc: 'أناقة الفروسية النبيلة في بلاط فرساي، توليفة مغرية من التفاح واللافندر محاطة بهالة من الفانيليا والهيل الفاخر.'
    },
    {
      keys: ['delina', 'ديلينا'],
      brand_en: 'Parfums de Marly',
      brand_ar: 'بارفيومز دي مارلي',
      name_en: 'Delina',
      name_ar: 'ديلينا',
      category: 'women',
      top_notes: 'ليتشي، راوند، برغموت، جوزة الطيب',
      middle_notes: 'ورد تركي ملكي، فاوانيا، فانيليا، مسك',
      base_notes: 'كشميران، أرز، بخور، نجيل الهند',
      main_accord: 'floral',
      accords: ['زهري', 'ورد', 'فاكهي', 'مسكي', 'منعش', 'حلو'],
      longevity: '5',
      sillage: '4',
      desc: 'باقة من الورد التركي والفاوانيا محلاة بنفحات الليتشي والراوند، عطر مفعم بالرقة والفخامة والأنوثة الطاغية.'
    },
    {
      keys: ['imagination', 'إيماجيناسيون'],
      brand_en: 'Louis Vuitton',
      brand_ar: 'لويس فيتون',
      name_en: 'Imagination',
      name_ar: 'إيماجيناسيون',
      category: 'men',
      top_notes: 'سيترون، برغموت كالابريا، برتقال صقلي',
      middle_notes: 'شاي أسود صيني، زنجبيل نيجيري، قرفة سيلانية',
      base_notes: 'أمبروكسان نقي، لبان، خشب الغاياك',
      main_accord: 'citrus',
      accords: ['حمضيات', 'شاي', 'تابلي دافئ', 'عنبري', 'منعش'],
      longevity: '5',
      sillage: '4',
      desc: 'انعكاس للخيال اللامحدود والرحلات الأسطورية، يمزج بين حمضيات إيطاليا الفائقة ونقاء الشاي الأسود والأمبروكسان.'
    },
    {
      keys: ['ombre-nomade', 'أمبر نوماد', 'اومبري نوماد'],
      brand_en: 'Louis Vuitton',
      brand_ar: 'لويس فيتون',
      name_en: 'Ombre Nomade',
      name_ar: 'أمبر نوماد',
      category: 'unisex',
      top_notes: 'عود أسام النادر، توت العليق',
      middle_notes: 'ورد جوري، بخور معتق، زعفران',
      base_notes: 'خشب البتولا، بنزوين، خشب العنبر',
      main_accord: 'oud',
      accords: ['عود', 'عنبري', 'مدخن', 'تابلي دافئ', 'جلدي', 'ورد'],
      longevity: '5',
      sillage: '5',
      desc: 'دوامة من العود الفاخر والبخور والجلود في قلب الصحراء، عطر القوة والمهابة لأصحاب الذوق الشرقي الرفيع.'
    },
    {
      keys: ['acqua-di-gio', 'أكوا دي جيو', 'اكوا دي جيو'],
      brand_en: 'Giorgio Armani',
      brand_ar: 'جورجيو أرماني',
      name_en: 'Acqua Di Gio',
      name_ar: 'أكوا دي جيو',
      category: 'men',
      top_notes: 'لايم، ليمون، برغموت، ياسمين، يوسفي',
      middle_notes: 'نوتات بحرية، كالون، خوخ، فريزيا، روزماري',
      base_notes: 'مسك أبيض، خشب الأرز، طحلب البلوط، باتشولي',
      main_accord: 'fresh',
      accords: ['بحري', 'حمضيات', 'أروماتك', 'منعش', 'زهري'],
      longevity: '4',
      sillage: '3',
      desc: 'نسيم البحر الأبيض المتوسط المتلألئ، التناغم الخالد بين الأمواج المنعشة والشمس الساطعة والأخشاب الأنيقة.'
    },
    {
      keys: ['hacivat', 'هاسيفات', 'هاتشيفات'],
      brand_en: 'Nishane',
      brand_ar: 'نيشاني',
      name_en: 'Hacivat',
      name_ar: 'هاسيفات',
      category: 'unisex',
      top_notes: 'أناناس ناضج، جريب فروت، برغموت',
      middle_notes: 'خشب الأرز، باتشولي، ياسمين',
      base_notes: 'طحلب البلوط، أخشاب جافة فاخرة',
      main_accord: 'woody',
      accords: ['حمضيات', 'خشبي', 'طحلبي', 'فاكهي', 'أروماتك'],
      longevity: '5',
      sillage: '5',
      desc: 'تحية للأناقة والروح الحرة، انفجار فاكهي من الأناناس والجريب فروت يرتكز على قاعدة خشبية طحلبية شديدة الثبات.'
    },
    {
      keys: ['khamrah', 'خمرة'],
      brand_en: 'Lattafa',
      brand_ar: 'لطافة',
      name_en: 'Khamrah',
      name_ar: 'خمرة',
      category: 'unisex',
      top_notes: 'قرفة دافئة، جوزة الطيب، برغموت',
      middle_notes: 'تمر، حلوى البرالين، مسك الروم',
      base_notes: 'فانيليا، فول التونكا، بنزوين، خشب العنبر، المر',
      main_accord: 'sweet',
      accords: ['حلو', 'تابلي دافئ', 'فانيليا', 'قرفة', 'خشبي'],
      longevity: '5',
      sillage: '5',
      desc: 'مزيج شرقي شرير بالحلاوة والدفء، يجمع نغمات التمر والبرالين مع التوابل الفاخرة وخشب العنبر.'
    },
    {
      keys: ['eros', 'فرزاتشي إيروس', 'فيرساتشي ايروس'],
      brand_en: 'Versace',
      brand_ar: 'فيرساتشي',
      name_en: 'Eros',
      name_ar: 'إيروس',
      category: 'men',
      top_notes: 'نعناع منعش، تفاح أخضر، ليمون إيطالي',
      middle_notes: 'فول التونكا، أمبروكسان، إبرة الراعي',
      base_notes: 'فانيليا مدغشقر، أرز فيرجينيا، نجيل الهند، طحلب البلوط',
      main_accord: 'sweet',
      accords: ['أروماتك', 'فانيليا', 'منعش', 'حلو', 'تابلي دافئ'],
      longevity: '5',
      sillage: '4',
      desc: 'إله الحب والشغف الأسطوري، توليفة مغناطيسية تدمج الانتعاش الحاد مع سحر الفانيليا وحبوب التونكا.'
    },
    {
      keys: ['stronger-with-you', 'سترونجر ويز يو'],
      brand_en: 'Giorgio Armani',
      brand_ar: 'جورجيو أرماني',
      name_en: 'Stronger With You Intensely',
      name_ar: 'سترونجر ويز يو إنتنسلي',
      category: 'men',
      top_notes: 'فلفل وردي، عرعر، بنفسج',
      middle_notes: 'كراميل مملح، قرفة، لافندر، مريمية',
      base_notes: 'فانيليا، فول التونكا، عنبر دافئ، جلد مدبوغ',
      main_accord: 'sweet',
      accords: ['حلو', 'تابلي دافئ', 'كراميل', 'فانيليا', 'عنبري'],
      longevity: '5',
      sillage: '5',
      desc: 'قصة حب عاطفية مكثفة تعزف على أوتار الكراميل والفانيليا والقرفة الدافئة لتمنح هالة لا تُقاوم.'
    },
    // Rou7 original catalog perfumes
    {
      keys: ['spanish-tobacco', 'سبانش توباكو', 'سبانش-توباكو', 'a44cc91d-55ca-4a3c-aa1c-e1f8b791155f'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Spanish Tobacco',
      name_ar: 'سبانش توباكو',
      category: 'unisex',
      top_notes: 'نوتات مائية منعشة، زعفران، حبوب التونكا',
      middle_notes: 'كاكاو غني، عنبر دافئ، تبغ إسباني فاخر',
      base_notes: 'سوسن مخملي، أخشاب عطرية نبيلة',
      main_accord: 'tobacco',
      accords: ['تبغ', 'عنبري', 'كاكاو', 'تابلي دافئ', 'خشبي'],
      longevity: '5',
      sillage: '5',
      desc: 'من اللحظة الأولى يفوح شذاه بنفحات الزعفران وحبوب التونكا، ممتزجاً بنعومة مع العنبر الدافئ وأوراق التبغ الإسباني وسوسن الأخشاب.'
    },
    {
      keys: ['greek-tobacco', 'جريك توباكو', '7dbf55ce-89bc-4a7b-a0e4-2057974a2c78'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Greek Tobacco',
      name_ar: 'جريك توباكو',
      category: 'unisex',
      top_notes: 'نرجس، ليتشي، ورد',
      middle_notes: 'مشمش، زهر البرتقال، سوسن',
      base_notes: 'تبغ يوناني فاخر، مسك عميق، فاوانيا',
      main_accord: 'tobacco',
      accords: ['تبغ', 'زهري', 'فاكهي', 'مسكي', 'عنبري'],
      longevity: '5',
      sillage: '4',
      desc: 'تحفة فنية تجمع بين أريج الزهور الساحرة وغموض التبغ اليوناني الفاخر والمسك العميق.'
    },
    {
      keys: ['blue-diamond', 'بلو دايموند', 'da81db46-af51-49ae-8de8-7560beb12b5d'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Blue Diamond Aqua',
      name_ar: 'بلو دايموند اكوا',
      category: 'unisex',
      top_notes: 'برغموت، نوتات بحرية، زعفران',
      middle_notes: 'إكليل الجبل (روزماري)، يلانج يلانج، حمضيات',
      base_notes: 'بخور فاخر، مسك دافئ، باتشولي',
      main_accord: 'fresh',
      accords: ['بحري', 'حمضيات', 'بخور', 'تابلي دافئ', 'مسكي'],
      longevity: '5',
      sillage: '4',
      desc: 'رحلة خيالية ساحرة تأخذك إلى شواطئ جزيرة غنّاء تنبض بذكريات منعشة من البرغموت والبحر والمسك والبخور.'
    },
    {
      keys: ['pink-diamond', 'بينك دايموند', '87f7e3c3-7263-4212-8cde-c13ac928e4b1'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Pink Diamond Sakura',
      name_ar: 'بينك دايموند ساكورا',
      category: 'women',
      top_notes: 'فاوانيا، زهر البرتقال، يوسفي',
      middle_notes: 'ورد مخملي، زنبق، زهر الكرز (ساكورا)',
      base_notes: 'خشب الصندل، مسك أبيض، عنبر دافئ',
      main_accord: 'floral',
      accords: ['زهري', 'ساكورا', 'مسكي', 'خشبي', 'حمضيات'],
      longevity: '4',
      sillage: '4',
      desc: 'تجسيد نقي لكل معاني الجمال، تتناغم بتلات الورد وزهر الكرز مع قوة خشب الصندل والمسك الأبيض.'
    },
    {
      keys: ['nude-coral', 'نود كورال', 'd6973def-50dd-4e75-8005-8ee22eb23872'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Nude Coral Diamond',
      name_ar: 'نود كورال دايموند',
      category: 'women',
      top_notes: 'برغموت منعش، تفاح، زعفران',
      middle_notes: 'زهر البرتقال، جوز الهند، خشب الغاياك',
      base_notes: 'فانيليا ناعمة، عنبر، كشميران دافئ',
      main_accord: 'vanilla',
      accords: ['فانيليا', 'جوز الهند', 'زهري', 'عنبري', 'خشبي'],
      longevity: '4',
      sillage: '4',
      desc: 'نغمة مضيئة في سيمفونية الغروب الساحرة تجمع رقصة البرغموت وزهر البرتقال وجوز الهند مع دفء الكشميران والفانيليا.'
    },
    {
      keys: ['black-diamond-incense', 'بلاك دايموند انسنس', '8b27644c-e280-422d-9574-bd5d3c99b72d'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Black Diamond Incense',
      name_ar: 'بلاك دايموند انسنس',
      category: 'unisex',
      top_notes: 'نوتات مائية، خشب البتولا، كشمش أسود',
      middle_notes: 'بخور شرقي فاخر، خشب الصندل، فانيليا ناعمة',
      base_notes: 'عنبر دافئ، جلود فاخرة، دخان معتق، عود ملكي',
      main_accord: 'oud',
      accords: ['عود', 'جلود', 'بخور', 'مدخن', 'عنبري'],
      longevity: '5',
      sillage: '5',
      desc: 'Oud الملكي بكامل قوته وجاذبيته في عبير ثمين من الجلود والأخشاب النبيلة والبخور المعتق.'
    },
    {
      keys: ['purple-heart', 'بيربل هارت', '384fa452-fb65-4aa4-abe9-a85894d1eaa4'],
      brand_en: 'Rou7',
      brand_ar: 'رُوح',
      name_en: 'Purple Heart Diamond',
      name_ar: 'بيربل هارت دايموند',
      category: 'women',
      top_notes: 'زهر البرتقال، كمثرى، فانيليا ناعمة',
      middle_notes: 'فلفل وردي، ياسمين، لوز',
      base_notes: 'خشب الكشمير، خشب الأرز، باتشولي فاخر',
      main_accord: 'floral',
      accords: ['زهري', 'فاكهي', 'فانيليا', 'خشبي', 'تابلي ناعم'],
      longevity: '4',
      sillage: '4',
      desc: 'يجسد الشغف والأناقة في سيمفونية يتعانق فيها زهر البرتقال والكمثرى مع رقة الياسمين وخشب الكشمير والأرز.'
    }
  ];

  function lookupEncyclopedia(query) {
    if (!query || typeof query !== 'string') return null;
    const cleanQ = query.toLowerCase()
      .replace(/^https?:\/\/[^\/]+\//i, '')
      .replace(/[_\-\/\.\?\=\&\#]+/g, ' ')
      .trim();

    for (const item of FAMOUS_ENCYCLOPEDIA) {
      for (const k of item.keys) {
        const cleanK = k.toLowerCase().replace(/[_\-]+/g, ' ');
        if (cleanQ.includes(cleanK) || query.toLowerCase().includes(k.toLowerCase())) {
          return item;
        }
      }
    }
    return null;
  }

  function suggestPyramidByAccord(accordOrCategory = '') {
    const acc = (accordOrCategory || '').toLowerCase();
    if (acc.includes('wood') || acc.includes('خشب')) {
      return {
        top: 'برغموت، فلفل وردي، هيل',
        heart: 'خشب الأرز، باتشولي، خشب الغاياك',
        base: 'خشب الصندل، عنبر، نجيل الهند'
      };
    }
    if (acc.includes('oud') || acc.includes('عود') || acc.includes('oriental') || acc.includes('شرق')) {
      return {
        top: 'زعفران، بخور، برغموت',
        heart: 'عود ملكي، ورد جوري، قرفة',
        base: 'عنبر دافئ، جلود فاخرة، مسك'
      };
    }
    if (acc.includes('fresh') || acc.includes('منعش') || acc.includes('citrus') || acc.includes('حمض')) {
      return {
        top: 'برغموت كالابريا، ليمون، نوتات بحرية',
        heart: 'لافندر فرنسي، روزماري، زهور بيضاء',
        base: 'مسك أبيض، خشب الأرز، عنبر ناعم'
      };
    }
    if (acc.includes('sweet') || acc.includes('حلو') || acc.includes('vanilla') || acc.includes('فانيل') || acc.includes('gourmand')) {
      return {
        top: 'كمثرى، فواكه حمراء، برتقال صقلي',
        heart: 'فانيليا ناعمة، كاكاو، حبوب التونكا',
        base: 'كراميل، فانيليا مدغشقر، خشب الصندل'
      };
    }
    if (acc.includes('tobacco') || acc.includes('تبغ')) {
      return {
        top: 'زعفران، زنجبيل، توابل دافئة',
        heart: 'تبغ إسباني فاخر، كاكاو، عسل',
        base: 'فانيليا، فول التونكا، أخشاب عطرية'
      };
    }
    if (acc.includes('floral') || acc.includes('زهر')) {
      return {
        top: 'يوسفي، فاوانيا، زهر البرتقال',
        heart: 'ورد تركي، ياسمين، زنبق الوادي',
        base: 'مسك أبيض، خشب الكشمير، خشب الصندل'
      };
    }
    if (acc.includes('leather') || acc.includes('جلد')) {
      return {
        top: 'توت العليق، زعفران، حبوب التونكا',
        heart: 'جلد أسود مدبوغ، ياسمين، بخور',
        base: 'عنبر، أخشاب البتولا، جلد الغزال'
      };
    }
    return {
      top: 'برغموت منعش، فلفل وردي، هيل',
      heart: 'لافندر، زهور بيضاء، توابل دافئة',
      base: 'أخشاب عطرية، مسك فاخر، عنبر دافئ'
    };
  }

  function extractSmartPyramid(text, fallbackCategory = '') {
    if (!text) return suggestPyramidByAccord(fallbackCategory);

    const clean = text
      .replace(/first\s*\d+\s*min/gi, '')
      .replace(/\d+\s*min\s*to\s*\d+\s*h/gi, '')
      .replace(/\d+\s*h\s*and\s*more/gi, '')
      .replace(/tap any note to learn how it smells/gi, '')
      .replace(/scent pyramid|olfactory pyramid|الهرم العطري/gi, '');

    let topNotes = '';
    let midNotes = '';
    let baseNotes = '';

    // 1. Structured block regex
    const tm = clean.match(/(?:^|\n)\s*(?:▲\s*)?(?:Top|Head|قمة العطر)\s*(?:\(Top\))?:?\s*([\s\S]*?)(?=(?:\n\s*(?:■\s*)?(?:Heart|Middle|قلب العطر))|$)/i);
    const hm = clean.match(/(?:^|\n)\s*(?:■\s*)?(?:Heart|Middle|قلب العطر)\s*(?:\(Heart\))?:?\s*([\s\S]*?)(?=(?:\n\s*(?:◼\s*)?(?:Base|Bottom|قاعدة العطر))|$)/i);
    const bm = clean.match(/(?:^|\n)\s*(?:◼\s*)?(?:Base|Bottom|قاعدة العطر)\s*(?:\(Base\))?:?\s*([\s\S]*?)(?=(?:\n\s*(?:###|##|Scent DNA|Performance))|$)/i);

    if (tm && tm[1].trim()) topNotes = tm[1].trim();
    if (hm && hm[1].trim()) midNotes = hm[1].trim();
    if (bm && bm[1].trim()) baseNotes = bm[1].trim();

    // 2. Sentence match: "Top notes are X; middle notes are Y; base notes are Z"
    if (!topNotes && !midNotes && !baseNotes) {
      const sMatch = clean.match(/(?:top|head)\s+notes?\s+(?:is|are|:)\s*([^;.]+)(?:;\s*(?:middle|heart)\s+notes?\s+(?:is|are|:)\s*([^;.]+))?(?:;\s*(?:base|bottom)\s+notes?\s+(?:is|are|:)\s*([^.]+))?/i);
      if (sMatch) {
        if (sMatch[1]) topNotes = sMatch[1];
        if (sMatch[2]) midNotes = sMatch[2];
        if (sMatch[3]) baseNotes = sMatch[3];
      }
    }

    // 3. Fallback: NLP note keyword scanner across freeform text
    if (!topNotes && !midNotes && !baseNotes) {
      const lower = clean.toLowerCase();
      const foundTop = [];
      const foundMid = [];
      const foundBase = [];

      const topK = ['bergamot', 'lemon', 'lime', 'citrus', 'mandarin', 'grapefruit', 'aquatic notes', 'sea notes', 'apple', 'pear', 'mint', 'pink pepper', 'pepper', 'saffron', 'cardamom', 'orange blossom', 'aldehydes', 'coriander'];
      const baseK = ['vanilla', 'amber', 'musk', 'sandalwood', 'cedarwood', 'cedar', 'oud', 'woody notes', 'leather', 'patchouli', 'tonka bean', 'vetiver', 'incense', 'benzoin', 'cashmeran', 'oakmoss', 'ambergris', 'smoke'];

      for (const [enKey, arVal] of NOTES_EN_TO_AR_ENTRIES) {
        if (lower.includes(enKey)) {
          if (topK.some(c => enKey.includes(c) || c.includes(enKey))) {
            if (!foundTop.includes(arVal)) foundTop.push(arVal);
          } else if (baseK.some(c => enKey.includes(c) || c.includes(enKey))) {
            if (!foundBase.includes(arVal)) foundBase.push(arVal);
          } else {
            if (!foundMid.includes(arVal)) foundMid.push(arVal);
          }
        }
      }

      if (foundTop.length) topNotes = foundTop.slice(0, 4).join('، ');
      if (foundMid.length) midNotes = foundMid.slice(0, 4).join('، ');
      if (foundBase.length) baseNotes = foundBase.slice(0, 4).join('، ');
    }

    // 4. Translate any remaining English notes
    if (topNotes && /[a-zA-Z]/.test(topNotes)) {
      topNotes = translateNotes(topNotes, 'ar');
    }
    if (midNotes && /[a-zA-Z]/.test(midNotes)) {
      midNotes = translateNotes(midNotes, 'ar');
    }
    if (baseNotes && /[a-zA-Z]/.test(baseNotes)) {
      baseNotes = translateNotes(baseNotes, 'ar');
    }

    // 5. If any tier was missing, fill with harmonious accord notes
    const defaults = suggestPyramidByAccord(fallbackCategory);
    if (!topNotes) topNotes = defaults.top;
    if (!midNotes) midNotes = defaults.heart;
    if (!baseNotes) baseNotes = defaults.base;

    return {
      top: topNotes,
      heart: midNotes,
      base: baseNotes
    };
  }

  // Export to global window namespace
  window.PerfumeI18n = {
    KNOWN_PERFUMES,
    FAMOUS_ENCYCLOPEDIA,
    NOTES_EN_TO_AR,
    NOTES_AR_TO_EN,
    translateNotes,
    translateDesc,
    getLocalizedProduct,
    lookupEncyclopedia,
    suggestPyramidByAccord,
    extractSmartPyramid
  };
})();
