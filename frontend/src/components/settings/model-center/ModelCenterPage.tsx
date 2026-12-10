import SidebarToggle from '../../studio/SidebarToggle';
import PageHeader from '@/components/shared/PageHeader';
import PageShell from '@/components/shared/PageShell';
import { useTranslation } from 'react-i18next';
import ModelCenterContent from './ModelCenterContent';

/**
 * 模型中心一级页面（/models）。
 *
 * 与「用户管理」页同构：PageShell 白板 + PageHeader（inline 变体，
 * leading 是侧栏收起按钮）+ 内容区。列表内部沿用 model-center 既有
 * v6/v7 结构，因此这里不重复提供「添加模型」按钮 —— 它在列表工具栏里，
 * 与筛选器同排，避免同一动作出现两个入口。
 *
 * 入口仍留在底部用户菜单与聊天区模型下拉，不进侧边栏一级导航：
 * 模型配置是低频配置任务，占用常驻导航的成本高于收益。
 */
export default function ModelCenterPage() {
  const { t } = useTranslation();

  return (
    <PageShell>
      <PageHeader
        variant="inline"
        leading={<SidebarToggle />}
        title={t('sidebar.modelCenter')}
        description={t('modelCenterPage.description')}
      />
      {/* 内容区不加横向内边距：内层 Tab / 工具栏 / 列表卡片在页面态下
          用 --mc-page-gutter 统一贴到页头导轨（见 model-center.css 的
          「页面态：内容列与页头同轴」），这里再叠一层会让列比页头窄。 */}
      <div className="page-content flex min-h-0 flex-1 flex-col">
        <ModelCenterContent />
      </div>
    </PageShell>
  );
}
