import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { useStore } from '../store';
import { AppBar, ConfirmDialog, IconButton, Segmented } from '../components/ui';
import { purgeExpired } from '../domain/ops';
import type { Accent } from '../domain/types';
import { cn } from '../utils/cn';

const ACCENTS: { id: Accent; color: string }[] = [
  { id: 'indigo', color: '#4f46e5' },
  { id: 'teal', color: '#0f766e' },
  { id: 'rose', color: '#be185d' },
  { id: 'amber', color: '#b45309' },
  { id: 'green', color: '#15803d' },
];

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="mx-4 mb-3 rounded-3xl border border-line bg-surface p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Settings({ back }: { back: () => void }) {
  const { t, data, settings, updateSettings, fmtDateTime, fmtNum } = useStore();
  // Shortening retention may permanently delete existing Trash items → ask first.
  const [pendingDays, setPendingDays] = useState<{ days: number; n: number } | null>(null);

  return (
    <div className="mx-auto min-h-full w-full max-w-2xl pb-10">
      <AppBar>
        <IconButton label={t('back')} onClick={back} className="rtl:rotate-180">
          <ArrowLeft size={22} />
        </IconButton>
        <h1 className="flex-1 px-1 text-xl font-bold">{t('settings')}</h1>
      </AppBar>

      <Section title={t('language')}>
        <Segmented
          value={settings.lang}
          onChange={(lang) => updateSettings({ lang })}
          options={[
            { value: 'ar', label: t('arabic') },
            { value: 'en', label: t('english') },
          ]}
        />
      </Section>

      <Section title={t('appearance')}>
        <p className="mb-2 text-xs font-medium text-muted">{t('theme')}</p>
        <Segmented
          value={settings.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'system', label: t('themeSystem') },
            { value: 'light', label: t('themeLight') },
            { value: 'dark', label: t('themeDark') },
          ]}
        />
        <p className="mb-2 mt-5 text-xs font-medium text-muted">{t('accent')}</p>
        <div className="flex gap-3">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              aria-label={a.id}
              aria-pressed={settings.accent === a.id}
              onClick={() => updateSettings({ accent: a.id })}
              className={cn(
                'flex h-12 w-12 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-surface transition',
                settings.accent === a.id && 'ring-2 ring-ink',
              )}
              style={{ background: a.color }}
            >
              {settings.accent === a.id && <Check size={20} />}
            </button>
          ))}
        </div>
      </Section>

      <Section title={t('retention')} desc={t('retentionDesc')}>
        <Segmented
          value={settings.retentionDays}
          onChange={(days) => {
            const n = purgeExpired(data, days, Date.now()).purged;
            if (n > 0) setPendingDays({ days, n });
            else updateSettings({ retentionDays: days });
          }}
          options={[7, 14, 30, 60, 90].map((n) => ({ value: n, label: t('daysN', { n: fmtNum(n) }) }))}
        />
      </Section>

      <Section title={t('dateFormat')}>
        <Segmented
          value={settings.hour12 ? '12' : '24'}
          onChange={(v) => updateSettings({ hour12: v === '12' })}
          options={[
            { value: '24', label: t('hour24') },
            { value: '12', label: t('hour12') },
          ]}
        />
        <p className="mb-2 mt-5 text-xs font-medium text-muted">{t('digits')}</p>
        <Segmented
          value={settings.arabicDigits ? 'ar' : 'en'}
          onChange={(v) => updateSettings({ arabicDigits: v === 'ar' })}
          options={[
            { value: 'en', label: t('digitsWestern') },
            { value: 'ar', label: t('digitsArabic') },
          ]}
        />
        <div className="mt-5 flex items-center justify-between rounded-2xl bg-sysbg px-4 py-3">
          <span className="text-xs text-muted">{t('preview')}</span>
          <span dir="ltr" className="font-semibold tabular-nums">
            {fmtDateTime(Date.now())}
          </span>
        </div>
      </Section>

      <p className="px-8 pt-2 text-center text-xs text-muted">{t('about')}</p>
      {pendingDays && (
        <ConfirmDialog
          title={t('retentionShortenTitle')}
          body={t('retentionShortenBody', { n: fmtNum(pendingDays.n), days: fmtNum(pendingDays.days) })}
          confirmLabel={t('confirm')}
          danger
          onClose={() => setPendingDays(null)}
          onConfirm={() => updateSettings({ retentionDays: pendingDays.days })}
        />
      )}
    </div>
  );
}
