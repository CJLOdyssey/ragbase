import { useMemo } from 'react';
import EChart from '../shared/EChartLazy';
import { STATUS_COLORS } from '../shared/statusColors';
import { useTranslation } from 'react-i18next';
import type {
  HealthFactorKey,
  HealthScorePayload,
  MonitoringScope,
  MonitoringThresholds,
} from '../../types/monitoring';
import { healthGaugeOption, healthTrendOption } from './chartOptions';
import { useHealthScoreHistoryQuery } from './useMonitoringQueries';

interface Props {
  /** 服务端 /monitoring/summary 返回的错误预算健康分。 */
  health: HealthScorePayload;
  /** 当前生效阈值，用于解释“分数与告警为何可能不同步”。 */
  thresholds: MonitoringThresholds;
  /** 全站视角不展示“当前管理员个人”的历史曲线，避免范围错觉。 */
  scope?: MonitoringScope;
}

export function gradeColor(score: number | null): string {
  if (score == null) return 'var(--color-text-muted)';
  if (score >= 80) return STATUS_COLORS.green;
  if (score >= 60) return STATUS_COLORS.amber;
  return STATUS_COLORS.red;
}

const FACTOR_I18N_KEY: Record<HealthFactorKey, string> = {
  retrieval: 'monitoring.health.factorRetrieval',
  latency: 'monitoring.health.factorLatency',
  satisfaction: 'monitoring.health.factorSatisfaction',
};

/**
 * 综合健康分竖卡（Datadog service health 式）：
 * 大仪表（服务端错误预算模型）+ 因子贡献条 + 近 7 天快照 sparkline。
 */
export default function HealthScoreCard({ health, thresholds, scope = 'me' }: Props) {
  const { t } = useTranslation();
  const { score, factors } = health;
  const color = gradeColor(score);

  // “谁在拖低总分”：只在确有因子低于 70（预算耗尽）时标注，
  // 避免全绿时也硬点一个“最低因子”。
  const weakest = useMemo(() => {
    const scored = factors.filter(
      (f): f is typeof f & { score: number } => f.score != null,
    );
    if (scored.length === 0) return null;
    return scored.reduce((min, f) => (f.score < min.score ? f : min));
  }, [factors]);
  const weakestKey =
    weakest && weakest.score < 70 ? weakest.key : null;

  // 近 7 天小时级快照；无数据时静默隐藏趋势区。
  const { data: history } = useHealthScoreHistoryQuery(168, scope !== 'all');
  const historyPoints = useMemo(() => history?.points ?? [], [history]);

  const option = useMemo(
    () =>
      healthGaugeOption({
        score,
        color,
        label: t('monitoring.health.title'),
      }),
    [score, color, t],
  );

  const trendOption = useMemo(
    () => healthTrendOption({ points: historyPoints }),
    [historyPoints],
  );

  return (
    <div
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-5 h-full flex flex-col"
      data-testid="health-score-card"
    >
      <div className="text-xs text-[var(--color-text-muted)]">
        {t('monitoring.health.title')}
      </div>
      <EChart
        option={option}
        height={150}
        className="mt-1"
        ariaLabel={`${t('monitoring.health.title')} ${score ?? '—'}`}
        testId="health-gauge"
      />
      <div className="flex flex-1 flex-col justify-center gap-3 mt-2 min-w-0">
        {factors.map((f) => (
          <div key={f.key} data-testid={`health-factor-${f.key}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2 font-mono text-[10px] text-[var(--color-text-muted)]">
              <span className="flex items-center gap-1">
                {t(FACTOR_I18N_KEY[f.key])}
                {weakestKey === f.key ? (
                  <span
                    className="rounded bg-[var(--color-surface-elevated)] px-1 py-0.5 text-[9px] text-[var(--color-danger,#dc2626)]"
                    data-testid={`health-drag-${f.key}`}
                  >
                    {t('monitoring.health.dragging', {
                      defaultValue: '拖低总分',
                    })}
                  </span>
                ) : null}
              </span>
              <span className="tabular-nums">
                {f.score == null ? '—' : f.score}
                {' · '}
                {Math.round(f.weight * 100)}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--color-surface-elevated)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${f.score ?? 0}%`,
                  background:
                    f.score == null
                      ? 'var(--color-surface-hover)'
                      : gradeColor(f.score),
                }}
              />
            </div>
          </div>
        ))}
        {historyPoints.length > 1 ? (
          <div data-testid="health-trend">
            <div className="font-mono text-[9px] text-[var(--color-text-muted)] mb-0.5">
              {t('monitoring.health.trendTitle')}
            </div>
            <EChart
              option={trendOption}
              height={56}
              ariaLabel={t('monitoring.health.trendTitle')}
              testId="health-trend-canvas"
            />
          </div>
        ) : null}
        <div className="font-mono text-[9px] leading-relaxed text-[var(--color-text-muted)]">
          {t('monitoring.health.budgetHint', {
            w1: Math.round(
              (factors.find((f) => f.key === 'retrieval')?.weight ?? 0) * 100,
            ),
            w2: Math.round(
              (factors.find((f) => f.key === 'latency')?.weight ?? 0) * 100,
            ),
            w3: Math.round(
              (factors.find((f) => f.key === 'satisfaction')?.weight ?? 0) *
                100,
            ),
          })}
        </div>
        <div
          className="font-mono text-[9px] leading-relaxed text-[var(--color-text-muted)]"
          data-testid="health-explain"
        >
          {t('monitoring.health.scoreFormula', {
            defaultValue:
              '总分 = Σ 因子分×权重；低于 70 表示至少一维预算耗尽。告警按单维度阈值/燃烧率触发，不对综合分告警。',
          })}
        </div>
        <div className="font-mono text-[9px] leading-relaxed text-[var(--color-text-muted)]">
          {t('monitoring.health.thresholdsLine', {
            defaultValue: `当前阈值：空召回 ≤${thresholds.max_empty_recall_pct}% · P95 ≤${thresholds.max_p95_latency_ms}ms · 好评率 ≥${Math.round(
              thresholds.min_good_ratio * 100,
            )}%`,
          })}
        </div>
      </div>
    </div>
  );
}
