import { lazy, Suspense, type ComponentProps } from 'react';

const EChart = lazy(() => import('./EChart'));

type Props = ComponentProps<typeof EChart>;

export type { EChartsOption } from './EChart';

export default function EChartLazy({ height = 180, ...props }: Props) {
  return (
    <Suspense
      fallback={
        <div style={{ width: '100%', height }} aria-busy="true" />
      }
    >
      <EChart height={height} {...props} />
    </Suspense>
  );
}
