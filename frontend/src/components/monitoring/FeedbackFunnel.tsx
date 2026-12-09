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
 * 反馈漏斗：回答 run → 已评价 run → 好评 run。
 *
 * 三级统一按 run 去重，保证单调收窄；原始评价条数单独在脚注呈现，
 * 用来解释“评价条数可以多于回答 run 数”的口径差异。
 */
export default function FeedbackFunnel({ summary }: Props) {
  const { t } = useTranslation();
  const { funnel, feedback } = summary;

  const stages: FunnelStage[] = useMemo(
    () => [
      {
        name: t('monitoring.funnel.answered'),
        value: funnel.feedback.answered_runs,
      },
      {
        name: t('monitoring.funnel.rated'),
        value: funnel.feedback.rated_runs,
      },
      {
        name: t('monitoring.funnel.goodRuns'),
        value: funnel.feedback.good_runs,
      },
    ],
    [t, funnel],
  );

  const option: EChartsOption = useMemo(
    () => retrievalFunnelOption({ stages }),
    [stages],
  );

  const hasAnswered = funnel.feedback.answered_runs > 0;

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-5">
      <h3 className="m-0 mb-2 text-sm font-medium text-[var(--color-text-primary)]">
        {t('monitoring.funnel.feedbackTitle')}
      </h3>
      {!hasAnswered ? (
        <EmptyState
          title={t('monitoring.noData')}
          description={t('monitoring.funnel.noAnsweredDesc', {
            defaultValue:
              '窗口内没有成功完成的回答 run；若评价条数不为 0，说明这些评价来自窗口外的回答。',
          })}
          centered
        />
      ) : (
        <>
          <EChart
            option={option}
            height={220}
            ariaLabel={t('monitoring.funnel.feedbackTitle')}
            testId="chart-feedback-funnel"
          />
          <p className="m-0 mt-1 font-mono text-[9px] leading-relaxed text-[var(--color-text-muted)]">
            {t('monitoring.funnel.feedbackUnit', {
              defaultValue: '单位：回答 run（按 run 去重）',
            })}
            {feedback.total > funnel.feedback.rated_runs
              ? ` · ${t('monitoring.funnel.feedbackDelta', {
                  defaultValue: `另有 ${
                    feedback.total - funnel.feedback.rated_runs
                  } 条评价来自窗口外回答或同一 run 的重复评价`,
                  count: feedback.total - funnel.feedback.rated_runs,
                })}`
              : ''}
          </p>
        </>
      )}
    </div>
  );
}
