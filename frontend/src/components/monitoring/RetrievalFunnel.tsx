import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonitoringSummary } from '../../types/monitoring';
import EmptyState from '../shared/EmptyState';
import EChart, { type EChartsOption } from '../shared/EChartLazy';
import { retrievalFunnelOption, type FunnelStage } from './chartOptions';

interface Props {
  summary: MonitoringSummary;
}

/**
 * 检索漏斗：总检索 → 有命中。
 *
 * 只承载“检索次数”单位，不与反馈条数拼成一条漏斗——
 * 后者按 run 去重，单位不同，拼接会制造“评价数 > 回答数”的假漏斗。
 */
export default function RetrievalFunnel({ summary }: Props) {
  const { t } = useTranslation();
  const { retrieval } = summary;

  const stages: FunnelStage[] = useMemo(
    () => [
      { name: t('monitoring.funnel.queries'), value: retrieval.total },
      {
        name: t('monitoring.funnel.hit'),
        value: Math.max(retrieval.total - retrieval.empty_recall_count, 0),
      },
    ],
    [t, retrieval],
  );

  const option: EChartsOption = useMemo(
    () => retrievalFunnelOption({ stages }),
    [stages],
  );

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-5">
      <h3 className="m-0 mb-2 text-sm font-medium text-[var(--color-text-primary)]">
        {t('monitoring.funnel.retrievalTitle')}
      </h3>
      {retrieval.total === 0 ? (
        <EmptyState
          title={t('monitoring.noData')}
          description={t('monitoring.funnel.emptyDesc')}
          centered
        />
      ) : (
        <>
          <EChart
            option={option}
            height={250}
            ariaLabel={t('monitoring.funnel.retrievalTitle')}
            testId="chart-funnel"
          />
          <p className="m-0 mt-1 font-mono text-[9px] text-[var(--color-text-muted)]">
            {t('monitoring.funnel.retrievalUnit', {
              defaultValue: '单位：检索次数（分母为窗口内全部检索）',
            })}
          </p>
        </>
      )}
    </div>
  );
}
