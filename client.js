window.__ModuleLoader__.load({
  id: 'dsh-peak-hours',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Dictionary namespace owned by this widget. */
    const NS = 'deepseekPeak';

    // ---------------------------------------------------------------------
    // DeepSeek API peak / off-peak rule
    // Source: https://api-docs.deepseek.com/quick_start/pricing (fetched 2026-11-17)
    //   "Off-peak rates are half of the peak rates. Peak hours are 01:00 - 04:00
    //    and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public
    //    holidays. All other hours are off-peak, including weekends and Chinese
    //    public holidays in full."
    // Both peak blocks sit inside one Beijing calendar day, so the UTC date of a
    // block is also the Beijing date a holiday exclusion is keyed on.
    // ---------------------------------------------------------------------
    const MINUTE = 60 * 1000;
    /** [startMinute, endMinute] since UTC midnight; start inclusive, end exclusive. */
    const PEAK_BLOCKS = [
      [1 * 60, 4 * 60],
      [6 * 60, 10 * 60],
    ];

    /**
     * Chinese statutory public holidays that fall on a weekday, in the Beijing
     * calendar. Weekends never appear here: weekends are off-peak in full, and
     * 调休 make-up workdays that land on a Saturday or Sunday stay off-peak.
     * Source: 国务院办公厅关于2027年部分节假日安排的通知 (国办发明电〔2026〕10号,
     * published 2026-11-05) — the next holiday after the 2026 National Day run.
     * Add the next year's notice here once it is published.
     */
    const CN_HOLIDAYS = new Set([
      '2027-01-01', // New Year's Day (Fri)
      '2027-02-05', // Spring Festival: Feb 5 (Fri) - Feb 13 (Sat)
      '2027-02-08',
      '2027-02-09',
      '2027-02-10',
      '2027-02-11',
      '2027-02-12',
      '2027-04-05', // Qingming (Mon)
      '2027-05-03', // Labour Day: May 1 (Sat) - May 5 (Wed)
      '2027-05-04',
      '2027-05-05',
      '2027-06-09', // Dragon Boat (Wed)
      '2027-09-15', // Mid-Autumn (Wed)
      '2027-10-01', // National Day: Oct 1 (Fri) - Oct 7 (Thu)
      '2027-10-04',
      '2027-10-05',
      '2027-10-06',
      '2027-10-07',
    ]);
    /** Last date the embedded holiday calendar is known to cover. */
    const HOLIDAY_CALENDAR_THROUGH = '2027-12-31';

    /** UTC calendar date of an instant as an ISO `YYYY-MM-DD` string. */
    function utcDateKey(date) {
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, '0');
      const d = String(date.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    /** True when a UTC day is a Monday-Friday working day without a Chinese holiday. */
    function isPeakDay(date) {
      const weekday = date.getUTCDay();
      if (weekday === 0 || weekday === 6) return false;
      return CN_HOLIDAYS.has(utcDateKey(date)) === false;
    }

    /** Start/end epochs of the peak blocks on one UTC day, or none. */
    function peakBlocksOfDay(date) {
      if (isPeakDay(date) === false) return [];
      const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
      return PEAK_BLOCKS.map(([start, end]) => [midnight + start * MINUTE, midnight + end * MINUTE]);
    }

    /**
     * Pricing state for one instant plus the next boundary between peak and
     * off-peak. A two-week scan clears the longest holiday run (National Day
     * plus the weekend) when the next peak block is several days away.
     */
    function pricingStateAt(now) {
      const today = new Date(now);
      const blocks = [];
      for (let offset = 0; offset <= 14; offset += 1) {
        const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset));
        blocks.push(...peakBlocksOfDay(day));
      }
      for (const [start, end] of blocks) {
        if (now >= start && now < end) return { peak: true, boundary: end };
      }
      for (const [start] of blocks) {
        if (start > now) return { peak: false, boundary: start };
      }
      return { peak: false, boundary: now + 24 * 60 * MINUTE };
    }

    /** Whole-minute breakdown of a remaining duration, rounded up (never `0m`). */
    function splitDuration(ms) {
      const totalMinutes = Math.max(1, Math.ceil(ms / MINUTE));
      return {
        d: Math.floor(totalMinutes / 1440),
        h: Math.floor((totalMinutes % 1440) / 60),
        m: totalMinutes % 60,
      };
    }

    /** Compact, localized countdown such as "1h 05m" or "2d 3h 0m". */
    function durationLabel(t, ms) {
      const { d, h, m } = splitDuration(ms);
      if (d > 0) return t('dur.d', { d, h, m });
      if (h > 0) return t('dur.h', { h, m });
      return t('dur.m', { m });
    }

    /** The frame-wide status pill registered into `shell.overlay`. */
    function PeakHoursPill({ t }) {
      const [now, setNow] = React.useState(() => Date.now());
      React.useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
      }, []);

      const state = pricingStateAt(now);
      const remaining = state.boundary - now;
      const countdown = durationLabel(t, remaining);
      const status = state.peak ? t('peak') : t('offPeak');
      const nextSwitch = new Date(state.boundary).toLocaleTimeString(undefined, {
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
      const calendarStale = utcDateKey(new Date(now)) > HOLIDAY_CALENDAR_THROUGH;
      const tooltip = [
        t('tip.rule'),
        t('tip.discount'),
        t('tip.next', { time: nextSwitch, zone }),
        calendarStale
          ? t('tip.calendarStale')
          : t('tip.calendar', { through: HOLIDAY_CALENDAR_THROUGH }),
      ].join('\n');
      // Amber while peak pricing applies, green while the 50% discount applies.
      const accent = state.peak
        ? 'var(--dsw-alias-state-warn-primary)'
        : 'var(--dsw-alias-state-success-primary)';

      return h(
        'div',
        {
          title: tooltip,
          'aria-label': `${t('brand')}: ${status}. ${
            state.peak ? t('nextOffPeak', { duration: countdown }) : t('nextPeak', { duration: countdown })
          }`,
          style: {
            position: 'fixed',
            right: 18,
            bottom: 18,
            zIndex: 1,
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '8px 12px 8px 11px',
            borderRadius: 14,
            background: 'var(--dsw-alias-bg-layer-1)',
            border: '1px solid var(--dsw-alias-border-l1)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)',
            color: 'var(--dsw-alias-label-primary)',
            fontFamily: 'inherit',
            lineHeight: 1.35,
            userSelect: 'none',
          },
        },
        h('span', {
          'aria-hidden': true,
          style: {
            flex: 'none',
            width: 9,
            height: 9,
            borderRadius: '50%',
            background: accent,
            boxShadow: `0 0 0 3px var(--dsw-alias-bg-layer-2), 0 0 9px ${accent}`,
          },
        }),
        h(
          'span',
          { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
          h(
            'span',
            {
              style: {
                fontSize: 9,
                fontWeight: 600,
                letterSpacing: '0.09em',
                textTransform: 'uppercase',
                color: 'var(--dsw-alias-label-secondary)',
              },
            },
            t('brand'),
          ),
          h(
            'span',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: 600,
                color: accent,
                transition: 'color 300ms ease',
              },
            },
            status,
            state.peak
              ? null
              : h(
                  'span',
                  {
                    style: {
                      fontSize: 9,
                      fontWeight: 600,
                      lineHeight: 1.5,
                      padding: '0 4px',
                      borderRadius: 5,
                      border: `1px solid ${accent}`,
                      color: accent,
                    },
                  },
                  t('discount'),
                ),
          ),
          h(
            'span',
            { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            state.peak
              ? t('nextOffPeak', { duration: countdown })
              : t('nextPeak', { duration: countdown }),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () =>
            ctx.locale.register(NS, {
              zh: {
                brand: 'DeepSeek API',
                peak: '高峰时段',
                offPeak: '低峰时段',
                discount: '5 折',
                nextPeak: '{duration}后进入高峰',
                nextOffPeak: '{duration}后进入低峰',
                'dur.d': '{d}天{h}小时{m}分',
                'dur.h': '{h}小时{m}分',
                'dur.m': '{m}分',
                'tip.rule': '高峰时段：周一至周五 UTC 01:00–04:00 和 06:00–10:00，不含中国法定节假日。',
                'tip.discount': '低峰时段的价格为高峰时段的 50%，适用于 deepseek-flash 和 deepseek-v4-pro。',
                'tip.next': '下次切换：{time}（{zone}）。',
                'tip.calendar': '已排除中国法定节假日，截至 {through}。',
                'tip.calendarStale': '节假日日历已过期，中国法定节假日期间可能误判为高峰。',
              },
              en: {
                brand: 'DeepSeek API',
                peak: 'Peak hours',
                offPeak: 'Off-peak',
                discount: '50% off',
                nextPeak: 'Peak in {duration}',
                nextOffPeak: 'Off-peak in {duration}',
                'dur.d': '{d}d {h}h {m}m',
                'dur.h': '{h}h {m}m',
                'dur.m': '{m}m',
                'tip.rule': 'Peak: Mon–Fri 01:00–04:00 and 06:00–10:00 UTC, excluding Chinese public holidays.',
                'tip.discount': 'Off-peak costs 50% of peak for deepseek-flash and deepseek-v4-pro.',
                'tip.next': 'Next switch: {time} {zone}.',
                'tip.calendar': 'Chinese public holidays excluded through {through}.',
                'tip.calendarStale': 'Holiday calendar is out of date; peak may be overestimated on Chinese public holidays.',
              },
              de: {
                brand: 'DeepSeek API',
                peak: 'Stoßzeit',
                offPeak: 'Nebenzeit',
                discount: '−50 %',
                nextPeak: 'Stoßzeit in {duration}',
                nextOffPeak: 'Nebenzeit in {duration}',
                'dur.d': '{d} T. {h} Std. {m} Min.',
                'dur.h': '{h} Std. {m} Min.',
                'dur.m': '{m} Min.',
                'tip.rule': 'Stoßzeit: Mo–Fr 01:00–04:00 und 06:00–10:00 UTC, außer chinesischen Feiertagen.',
                'tip.discount': 'In der Nebenzeit kostet die Nutzung 50 % des Stoßzeitpreises (deepseek-flash und deepseek-v4-pro).',
                'tip.next': 'Nächster Wechsel: {time} {zone}.',
                'tip.calendar': 'Chinesische Feiertage bis {through} berücksichtigt.',
                'tip.calendarStale': 'Feiertagskalender veraltet; an chinesischen Feiertagen kann die Stoßzeit falsch angezeigt werden.',
              },
              es: {
                brand: 'DeepSeek API',
                peak: 'Horas punta',
                offPeak: 'Horas valle',
                discount: '50 % menos',
                nextPeak: 'Horas punta en {duration}',
                nextOffPeak: 'Horas valle en {duration}',
                'dur.d': '{d} d {h} h {m} min',
                'dur.h': '{h} h {m} min',
                'dur.m': '{m} min',
                'tip.rule': 'Horas punta: lun–vie 01:00–04:00 y 06:00–10:00 UTC, excepto festivos chinos.',
                'tip.discount': 'En horas valle el precio es el 50 % del de horas punta (deepseek-flash y deepseek-v4-pro).',
                'tip.next': 'Próximo cambio: {time} {zone}.',
                'tip.calendar': 'Festivos chinos excluidos hasta {through}.',
                'tip.calendarStale': 'El calendario de festivos está desactualizado; en festivos chinos puede mostrarse horas punta por error.',
              },
              fr: {
                brand: 'DeepSeek API',
                peak: 'Heures pleines',
                offPeak: 'Heures creuses',
                discount: '−50 %',
                nextPeak: 'Heures pleines dans {duration}',
                nextOffPeak: 'Heures creuses dans {duration}',
                'dur.d': '{d} j {h} h {m} min',
                'dur.h': '{h} h {m} min',
                'dur.m': '{m} min',
                'tip.rule': 'Heures pleines : lun–ven 01:00–04:00 et 06:00–10:00 UTC, hors jours fériés chinois.',
                'tip.discount': 'En heures creuses, le tarif est de 50 % du tarif des heures pleines (deepseek-flash et deepseek-v4-pro).',
                'tip.next': 'Prochain changement : {time} {zone}.',
                'tip.calendar': "Jours fériés chinois exclus jusqu'au {through}.",
                'tip.calendarStale': 'Le calendrier des jours fériés est obsolète ; les heures pleines peuvent être affichées à tort pendant les jours fériés chinois.',
              },
              ja: {
                brand: 'DeepSeek API',
                peak: 'ピーク時間',
                offPeak: 'オフピーク',
                discount: '50% OFF',
                nextPeak: '{duration}後にピーク',
                nextOffPeak: '{duration}後にオフピーク',
                'dur.d': '{d}日{h}時間{m}分',
                'dur.h': '{h}時間{m}分',
                'dur.m': '{m}分',
                'tip.rule': 'ピーク時間：月〜金 UTC 01:00–04:00 と 06:00–10:00（中国の祝日を除く）。',
                'tip.discount': 'オフピークの料金はピークの 50% です（deepseek-flash と deepseek-v4-pro）。',
                'tip.next': '次回切り替え：{time} {zone}。',
                'tip.calendar': '中国の祝日は {through} まで反映済み。',
                'tip.calendarStale': '祝日カレンダーが古いため、中国の祝日でもピークと表示される場合があります。',
              },
              pt: {
                brand: 'DeepSeek API',
                peak: 'Horário de pico',
                offPeak: 'Fora de pico',
                discount: '50% off',
                nextPeak: 'Pico em {duration}',
                nextOffPeak: 'Fora de pico em {duration}',
                'dur.d': '{d}d {h}h {m}min',
                'dur.h': '{h}h {m}min',
                'dur.m': '{m}min',
                'tip.rule': 'Pico: seg–sex 01:00–04:00 e 06:00–10:00 UTC, exceto feriados chineses.',
                'tip.discount': 'Fora de pico o preço é 50% do pico (deepseek-flash e deepseek-v4-pro).',
                'tip.next': 'Próxima troca: {time} {zone}.',
                'tip.calendar': 'Feriados chineses excluídos até {through}.',
                'tip.calendarStale': 'O calendário de feriados está desatualizado; feriados chineses podem aparecer como pico.',
              },
              ru: {
                brand: 'DeepSeek API',
                peak: 'Часы пик',
                offPeak: 'Непиковые часы',
                discount: '−50 %',
                nextPeak: 'Пик через {duration}',
                nextOffPeak: 'Непиковые через {duration}',
                'dur.d': '{d} д {h} ч {m} мин',
                'dur.h': '{h} ч {m} мин',
                'dur.m': '{m} мин',
                'tip.rule': 'Часы пик: пн–пт 01:00–04:00 и 06:00–10:00 UTC, кроме китайских праздников.',
                'tip.discount': 'В непиковые часы цена составляет 50 % от пиковой (deepseek-flash и deepseek-v4-pro).',
                'tip.next': 'Следующее переключение: {time} {zone}.',
                'tip.calendar': 'Китайские праздники учтены до {through}.',
                'tip.calendarStale': 'Календарь праздников устарел; в китайские праздники возможна неверная индикация часов пик.',
              },
            }),
          'peak-hours: dictionaries',
        );
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'peak-hours',
              order: 40,
              locale: NS,
            },
            PeakHoursPill,
          ),
        );
      },
    };
  },
});
