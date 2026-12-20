import type { ComponentType, CSSProperties, SVGProps } from 'react';
import AzureColor from '@lobehub/icons/es/Azure/components/Color';
import BaichuanColor from '@lobehub/icons/es/Baichuan/components/Color';
import BaiduColor from '@lobehub/icons/es/Baidu/components/Color';
import DeepSeekColor from '@lobehub/icons/es/DeepSeek/components/Color';
import InfinigenceColor from '@lobehub/icons/es/Infinigence/components/Color';
import MinimaxColor from '@lobehub/icons/es/Minimax/components/Color';
import MoonshotMono from '@lobehub/icons/es/Moonshot/components/Mono';
import OpenAIMono from '@lobehub/icons/es/OpenAI/components/Mono';
import PPIOColor from '@lobehub/icons/es/PPIO/components/Color';
import QwenColor from '@lobehub/icons/es/Qwen/components/Color';
import SenseNovaColor from '@lobehub/icons/es/SenseNova/components/Color';
import SiliconCloudColor from '@lobehub/icons/es/SiliconCloud/components/Color';
import SparkColor from '@lobehub/icons/es/Spark/components/Color';
import StepfunColor from '@lobehub/icons/es/Stepfun/components/Color';
import TencentColor from '@lobehub/icons/es/Tencent/components/Color';
import VolcengineColor from '@lobehub/icons/es/Volcengine/components/Color';
import ZeroOneColor from '@lobehub/icons/es/ZeroOne/components/Color';
import ZhipuColor from '@lobehub/icons/es/Zhipu/components/Color';
import { Box } from '../modules';
import { providerMeta } from '../../settings/model-center/meta';
import huaweiSvg from './brands/huawei.svg?raw';
import xiaomiMimoSvg from './brands/xiaomi-mimo.svg?raw';

type BrandIconProps = SVGProps<SVGSVGElement> & { size?: number | string };
type BrandIcon = ComponentType<BrandIconProps>;

/**
 * 多色品牌图标：保留 Lobe 组件内部的原始 fill，不使用 Mono 版本，也不在
 * CSS 中给这些节点设置 fill/currentColor。OpenAI、Moonshot 的品牌本身就是
 * 单色，继续使用 Mono，由 currentColor 跟随主题。
 */
const COLOR_PROVIDER_ICONS: Record<string, BrandIcon> = {
  azure: AzureColor,
  baichuan: BaichuanColor,
  qianfan: BaiduColor,
  deepseek: DeepSeekColor,
  infinigence: InfinigenceColor,
  minimax: MinimaxColor,
  ppio: PPIOColor,
  dashscope: QwenColor,
  aliyun: QwenColor,
  sensenova: SenseNovaColor,
  siliconflow: SiliconCloudColor,
  iflytek: SparkColor,
  stepfun: StepfunColor,
  tencent: TencentColor,
  volcengine: VolcengineColor,
  yi: ZeroOneColor,
  zhipu: ZhipuColor,
};

const MONO_PROVIDER_ICONS: Record<string, BrandIcon> = {
  openai: OpenAIMono,
  moonshot: MoonshotMono,
};

/** Lobe Hub v1.98 没有内置这两个品牌，使用本地 SVG 并明确品牌色。 */
const RAW_PROVIDER_ICONS: Record<string, { svg: string; color: string }> = {
  huawei: { svg: huaweiSvg, color: '#CF0A2C' },
  mimo: { svg: xiaomiMimoSvg, color: '#FF6900' },
};

interface BrandStyle extends CSSProperties {
  '--brand-size'?: string;
}

export function ProviderIcon({
  provider,
  label,
  size = 18,
  className = '',
}: {
  provider: string;
  label?: string;
  /** 可见图标尺寸；外层标记槽位仍由 CSS 控制。 */
  size?: number;
  className?: string;
}) {
  const meta = providerMeta(provider, label);
  const ColorIcon = COLOR_PROVIDER_ICONS[meta.key];
  const MonoIcon = MONO_PROVIDER_ICONS[meta.key];
  const rawIcon = RAW_PROVIDER_ICONS[meta.key];
  const tone = ColorIcon ? 'brand' : MonoIcon ? 'mono' : rawIcon ? 'brand' : 'fallback';

  return (
    <span
      className={`rb-mark rb-mark-${meta.key} ${className}`.trim()}
      style={{ '--brand-size': `${size}px` } as BrandStyle}
      data-brand-tone={tone}
      aria-hidden="true"
    >
      {ColorIcon ? (
        <ColorIcon size={size} className="rb-brand rb-brand-color" />
      ) : MonoIcon ? (
        <MonoIcon size={size} className="rb-brand rb-brand-mono" />
      ) : rawIcon ? (
        <span
          className="rb-brand rb-brand-raw"
          style={{ color: rawIcon.color }}
          dangerouslySetInnerHTML={{ __html: rawIcon.svg }}
        />
      ) : (
        <Box size={16} strokeWidth={1.5} className="rb-mark-box" />
      )}
    </span>
  );
}
