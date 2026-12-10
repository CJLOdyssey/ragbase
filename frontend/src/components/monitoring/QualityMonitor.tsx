import { useMemo, useState, type ComponentType } from 'react';
import { useAuth } from '../auth/AuthContext';
import PageHeader from '../shared/PageHeader';
import PageShell from '../shared/PageShell';
import SidebarToggle from '../studio/SidebarToggle';
import { SlidersHorizontal } from '@/components/icons/modules';
import { listKnowledgeBases } from '@/data/knowledge_bases';
import UiButton from '@/ui/button';
import { useQuery } from '@tanstack/react-query';
import { DatePicker } from 'antd';
import { AppSelect } from '../common/app_select';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import type { MonitoringScope, TimeRangeQuery } from '../../types/monitoring';
import MonitoringSettingsModal from './MonitoringSettingsModal';
import MonitoringTabs from './MonitoringTabs';
import ConversionPanel from './panels/ConversionPanel';
import DiagnosisPanel from './panels/DiagnosisPanel';
import FeedbackPanel from './panels/FeedbackPanel';
import OverviewPanel from './panels/OverviewPanel';
import {
  useMonitoringSettingsQuery,
  useUpdateMonitoringSettings,
} from './useMonitoringQueries';
import { useMonitoringTab, type MonitoringTabKey } from './useMonitoringTab';

const WINDOWS = [
  { hours: 24, key: 'monitoring.windowDay' },
  { hours: 24 * 7, key: 'monitoring.windowWeek' },
  { hours: 24 * 30, key: 'monitoring.windowMonth' },
  // 0 表示全部时间 —— 后端会为其构建有界网格。
  { hours: 0, key: 'monitoring.windowAll' },
] as const;

/** 演示库常见“今天刚导入、昨天没有数据”，默认 24h 会直接空屏。 */
const DEFAULT_WINDOW_HOURS = 24 * 7;

/** 自定义范围激活时下发给全部子面板的统一时间参数。 */
function buildTimeQuery(
  range: [Dayjs, Dayjs] | null,
  windowHours: number,
  scope: MonitoringScope,
  knowledgeBaseId: string | undefined,
): TimeRangeQuery {
  const base = range
    ? {
        window_hours: 0,
        since: range[0].toISOString(),
        until: range[1].toISOString(),
      }
    : { window_hours: windowHours };
  return {
    ...base,
    scope,
    ...(knowledgeBaseId ? { knowledge_base_id: knowledgeBaseId } : {}),
  };
}

interface PanelProps {
  timeQuery: TimeRangeQuery;
  /** 空窗口时一键跳到“最近数据”所在的窗口。 */
  onWindowChange: (hours: number) => void;
}

const PANELS: Record<MonitoringTabKey, ComponentType<PanelProps>> = {
  overview: OverviewPanel,
  conversion: ConversionPanel,
  diagnosis: DiagnosisPanel,
  feedback: FeedbackPanel,
};

/**
 * 质量监控壳层：共享时间控件、视角/知识库筛选与阈值设置；
 * 各 Tab 的数据获取与图表渲染下沉到 panels/ 下自治面板。
 */
export default function QualityMonitor() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [windowHours, setWindowHours] = useState(DEFAULT_WINDOW_HOURS);
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [scope, setScope] = useState<MonitoringScope>('me');
  const [knowledgeBaseId, setKnowledgeBaseId] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const settingsQuery = useMonitoringSettingsQuery();
  const updateSettings = useUpdateMonitoringSettings();
  const kbQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
    staleTime: 60_000,
  });

  const isAdmin = Boolean(user?.roles?.includes('admin'));
  const timeQuery = useMemo(
    () => buildTimeQuery(range, windowHours, scope, knowledgeBaseId),
    [range, windowHours, scope, knowledgeBaseId],
  );
  const { tab, setTab } = useMonitoringTab();

  const ActivePanel = PANELS[tab];
  const thresholds = settingsQuery.data?.thresholds;
  const defaults = settingsQuery.data?.defaults;
  const canEdit = Boolean(settingsQuery.data?.can_edit);

  return (
    <div className="flex h-full flex-col">
      <PageShell>
        <PageHeader leading={<SidebarToggle />} title={t('monitoring.title')}>
          <DatePicker.RangePicker
            popupClassName="mobile-picker"
            showTime={{ format: 'HH:mm' }}
            format="YYYY-MM-DD HH:mm"
            value={range}
            allowClear
            disabledDate={(d) => d.isAfter(dayjs(), 'day')}
            onChange={(v) =>
              setRange(
                v && v[0] && v[1] ? ([v[0], v[1]] as [Dayjs, Dayjs]) : null,
              )
            }
            placeholder={[t('monitoring.rangeStart'), t('monitoring.rangeEnd')]}
            data-testid="custom-range"
          />
          <div className="hidden md:block flex-1" />

          {isAdmin ? (
            <div
              className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shrink-0"
              aria-label={t('monitoring.scopeLabel', {
                defaultValue: '数据范围',
              })}
            >
              {(['me', 'all'] as MonitoringScope[]).map((value) => (
                <UiButton
                  key={value}
                  className={`px-2 py-1.5 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 sm:px-3 sm:text-sm ${
                    scope === value
                      ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                      : 'bg-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                  onClick={() => setScope(value)}
                  aria-pressed={scope === value}
                  data-testid={`scope-${value}`}
                >
                  {value === 'me'
                    ? t('monitoring.scopeMe', { defaultValue: '本人' })
                    : t('monitoring.scopeAll', { defaultValue: '全站' })}
                </UiButton>
              ))}
            </div>
          ) : (
            <span
              className="whitespace-nowrap text-xs text-[var(--color-text-muted)]"
              data-testid="scope-self-hint"
            >
              {t('monitoring.scopeSelfOnly', {
                defaultValue: '数据范围：仅本人',
              })}
            </span>
          )}

          <AppSelect
            className="min-w-[150px] max-w-[210px]"
            popupClassName="mobile-picker"
            value={knowledgeBaseId}
            allowClear
            options={(kbQuery.data ?? []).map((kb) => ({
              value: kb.id,
              label: kb.name,
            }))}
            placeholder={t('monitoring.kbAll', { defaultValue: '全部知识库' })}
            onChange={(value) => setKnowledgeBaseId(value || undefined)}
            data-testid="kb-filter"
          />

          <UiButton
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2.5 py-2 text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] sm:text-sm"
            onClick={() => setSettingsOpen(true)}
            data-testid="threshold-settings"
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            {t('monitoring.thresholds', { defaultValue: '阈值' })}
          </UiButton>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shrink-0">
            {WINDOWS.map((w) => (
              <UiButton
                key={w.hours}
                className={`px-2 py-1.5 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 sm:px-3 sm:text-sm ${
                  !range && windowHours === w.hours
                    ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                    : 'bg-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
                onClick={() => {
                  setRange(null);
                  setWindowHours(w.hours);
                }}
                data-testid={`window-${w.hours}`}
              >
                {t(w.key)}
              </UiButton>
            ))}
          </div>
        </PageHeader>

        <div className="page-content page-scroll flex-1 overflow-y-auto min-h-0 px-4 pb-6 pt-4 sm:px-6 sm:pb-6 sm:pt-5 lg:px-10">
          <div className="flex flex-col gap-4">
            <MonitoringTabs tab={tab} onChange={setTab} />
            <ActivePanel
              timeQuery={timeQuery}
              onWindowChange={(hours) => {
                setRange(null);
                setWindowHours(hours);
              }}
            />
          </div>
        </div>
      </PageShell>

      {settingsOpen && thresholds && defaults ? (
        <MonitoringSettingsModal
          open
          thresholds={thresholds}
          defaults={defaults}
          canEdit={canEdit}
          saving={updateSettings.isPending}
          error={
            updateSettings.isError
              ? t('monitoring.settingsSaveFailed', {
                  defaultValue: '保存失败，请稍后重试。',
                })
              : null
          }
          onClose={() => setSettingsOpen(false)}
          onSave={(next) =>
            updateSettings.mutate(next, {
              onSuccess: () => setSettingsOpen(false),
            })
          }
        />
      ) : null}
    </div>
  );
}
