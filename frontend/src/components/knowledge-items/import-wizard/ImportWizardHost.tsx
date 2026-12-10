import type { KbParserConfig } from '@/data/knowledge_bases';
import ImportWizard from './ImportWizard';
import { useImportWizard } from './useImportWizard';

interface ImportWizardHostProps {
  kbId: string;
  initialConfig?: KbParserConfig | null;
  onClose: () => void;
  onFinished: () => void;
}

/**
 * 只有「数据集视图」才挂载向导：参数设置是知识库级配置，
 * 未归属知识库的独立条目页仍走原来的直传路径。
 * 每次打开都由父组件重新挂载，状态天然重置。
 */
export default function ImportWizardHost({
  kbId,
  initialConfig,
  onClose,
  onFinished,
}: ImportWizardHostProps) {
  const wizard = useImportWizard({ kbId, initialConfig, onClose, onFinished });
  return <ImportWizard open wizard={wizard} />;
}
