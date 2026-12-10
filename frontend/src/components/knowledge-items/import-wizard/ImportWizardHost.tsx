import type { KbParserConfig } from '@/data/knowledge_bases';
import ImportWizard from './ImportWizard';
import { useImportWizard } from './useImportWizard';

interface ImportWizardHostProps {
  kbId: string;
  initialConfig?: KbParserConfig | null;
  onClose: () => void;
  onFinished: () => void;
  /** 页面模式开启断点续填；单测默认关闭，避免用例之间互相恢复状态。 */
  persist?: boolean;
}

/**
 * 向导的有状态宿主：把状态机接到展示层上，页面只负责路由/面包屑/进出场。
 *
 * 参数设置写入知识库级 parser_config，因此必须已有 kbId；
 * 未归属知识库的独立条目页仍走原来的直传路径。
 */
export default function ImportWizardHost({
  kbId,
  initialConfig,
  onClose,
  onFinished,
  persist = false,
}: ImportWizardHostProps) {
  const wizard = useImportWizard({
    kbId,
    initialConfig,
    onClose,
    onFinished,
    persist,
  });
  return <ImportWizard wizard={wizard} />;
}
