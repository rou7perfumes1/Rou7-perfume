(function (root) {
  'use strict';

  const fields = ['top_notes', 'middle_notes', 'base_notes'];
  const atlas = {
    fresh: [
      'pineapple|أناناس', 'bergamot|برغموت|برجاموت', 'apple|granny smith|تفاح',
      'orange|برتقال', 'lemon|citron|ليمون|سيترون',
      'mandarin|tangerine|يوسفي', 'grapefruit|جريب فروت', 'pear|كمثرى',
      'cherry|كرز', 'apricot|مشمش',
      'black currant|blackcurrant|كشمش أسود', 'lychee|litchi|ليتشي',
      'fig|تين', 'dates|date|تمر', 'cranberry|توت بري',
      'rose|ورد', 'jasmine|ياسمين',
      'orange blossom|orange blossoms|orange flower|orange flowers|neroli|زهر البرتقال|أزهار البرتقال|زهور البرتقال|زهرة البرتقال|نيرولي',
      'lavender|لافندر|خزامى', 'iris|orris|سوسن',
      'mint|نعناع', 'pink pepper|فلفل وردي', 'cardamom|هيل', 'saffron|زعفران',
      'peony|فاوانيا'
    ],
    warm: [
      'sandalwood|خشب الصندل|صندل', 'cedarwood|cedar wood|cedar|خشب الأرز',
      'oud|agarwood|خشب العود|عود', 'birch|خشب البتولا|بتولا',
      'vetiver|نجيل الهند|فيتيفر',
      'amber|عنبر', 'incense|frankincense|olibanum|بخور|لبان',
      'oak moss|oakmoss|طحلب البلوط|طحلب السنديان|أوكموس',
      'musk|ambrette|مسك|أمبريت', 'suede|leather|جلد|جلود',
      'vanilla|فانيليا', 'cinnamon|قرفة', 'tonka bean|tonka|تونكا',
      'tobacco|تبغ|توباكو', 'coffee|قهوة',
      'cocoa|cacao|كاكاو', 'coconut|جوز الهند', 'caramel|كراميل|سكر مكرمل',
      'patchouli|باتشولي', 'black tea|tea|شاي أسود|شاي',
      'ginger|زنجبيل', 'aquatic notes|sea notes|marine notes|نوتات بحرية|نوتات مائية|نفحات بحرية',
      'white flowers|white floral|زهور بيضاء', 'guaiac wood|gaiac wood|خشب الغاياك',
      'resin|benzoin|راتنج|بنزوين'
    ]
  };

  const translations = new Map(Object.entries({
    'oak moss': { ar: 'طحلب البلوط', en: 'Oakmoss' },
    'لافندر': { ar: 'لافندر', en: 'Lavender' },
    'خزامى': { ar: 'خزامى', en: 'Lavender' },
    'سيترون': { en: 'Citron' },
    'برتقال صقلي': { en: 'Sicilian orange' },
    'شاي أسود صيني': { en: 'Chinese black tea' },
    'زنجبيل نيجيري': { en: 'Nigerian ginger' },
    'قرفة سيلانية': { en: 'Ceylon cinnamon' },
    'أمبروكسان نقي': { en: 'Ambroxan' },
    'لبان': { en: 'Frankincense' }
  }).map(([name, labels]) => [normalize(name), labels]));

  function normalize(value) {
    return value.toLowerCase().replace(/[\u0640\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  const matches = Object.entries(atlas).flatMap(([sheet, cells]) => cells.flatMap((cell, index) => {
    const [key, ...aliases] = cell.split('|');
    const item = { key, sheet, index };
    return [key, ...aliases].map(alias => ({ alias: normalize(alias), item }));
  })).sort((a, b) => b.alias.length - a.alias.length);

  function artFor(note) {
    const value = normalize(note);
    // These named notes have a different scent profile from the shorter names they contain.
    if (/^(?:ambergris|عنبر الحوت|amber wood|amberwood|خشب العنبر|cherry blossom|زهر الكرز|مسك الروم)(?: |$)/u.test(value)) {
      return null;
    }
    return matches.find(({ alias }) => value === alias
      || ` ${value} `.includes(` ${alias} `)
      || ` ${value} `.includes(` ال${alias} `))?.item || null;
  }

  function splitNotes(value) {
    return (Array.isArray(value) ? value : String(value || '').split(/[,،;؛|\n]+/))
      .map(note => String(note).trim()).filter(Boolean);
  }

  function getLevels(data, meta, language, translate = value => value) {
    const other = language === 'ar' ? 'en' : 'ar';
    return fields.map(field => {
      const saved = splitNotes(data[field] || meta?.[field]);
      const localized = splitNotes(meta?.[`${field}_${language}`]);
      const notes = saved.length ? saved : localized.length ? localized : splitNotes(meta?.[`${field}_${other}`]);
      // Older records may have only one language. Translate each note to keep the art and label paired.
      return notes.map(note => {
        const label = translations.get(normalize(note))?.[language] || translate(note, language) || note;
        return { label, art: artFor(note) };
      });
    });
  }

  function renderArt(levels, activeLevel = -1, activeNote = -1) {
    if (!levels.some(level => level.length)) return '';

    return `<div class="scent-glass" aria-hidden="true">
      <img class="scent-glass-shell" src="assets/scent-pyramid/crystal.webp" width="900" height="900" alt="" loading="lazy" decoding="async">
      ${levels.map((notes, level) => {
        const chosen = level === activeLevel ? notes[activeNote]?.art : null;
        const arranged = new Map();
        const images = notes.map(note => note.art).filter(Boolean);
        for (const art of chosen ? [chosen, ...images] : images) arranged.set(art.key, art);
        const visible = [...arranged.values()].slice(0, level === 0 ? 3 : 4);
        return `<div class="scent-glass-tier" data-tier="${level}">
          <div class="scent-glass-ingredients">
            ${visible.map(art => `<span class="scent-ingredient scent-ingredient--${art.sheet}${art.key === chosen?.key ? ' is-selected' : ''}"
              data-ingredient="${art.key}" style="--note-x:${(art.index % 5) * 25}%;--note-y:${Math.floor(art.index / 5) * 25}%"></span>`).join('')}
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  const api = { getLevels, renderArt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rou7ScentPyramid = api;
})(typeof globalThis === 'object' ? globalThis : this);
