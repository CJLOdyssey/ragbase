import type { ReactNode } from 'react';
import { ProviderIcon } from '@/components/icons/model/ProviderIcon';
import { Box } from '@/components/icons/modules';
import type { ModelInfo } from '@/data/models';

/** 下拉列表统一图标：只使用模型数据里的 provider，缺失时回退项目立方体图标。 */
export function modelOptionIcon(
  model?: Pick<ModelInfo, 'provider' | 'label'>,
): ReactNode {
  if (!model?.provider) {
    return <Box size={16} strokeWidth={2} />;
  }
  return (
    <ProviderIcon
      provider={model.provider}
      label={model.label || model.provider}
      size={16}
    />
  );
}
