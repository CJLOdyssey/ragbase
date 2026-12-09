import type {
  KbParserConfig,
  KnowledgeBase,
  ParserConfigForm,
} from '@/data/knowledge_bases';

const DEFAULT_CHUNK_SIZE = 512;
const DEFAULT_OVERLAP = 64;

export const AVATAR_PRESETS = [
  '📚',
  '📘',
  '🗂️',
  '📊',
  '🧠',
  '🔍',
  '💡',
  '🧩',
  '🌐',
  '🛠️',
  '⚙️',
  '📝',
];

function parseConfig(pc: KbParserConfig | null | undefined): ParserConfigForm {
  return {
    chunkSize: pc?.chunk_size ?? DEFAULT_CHUNK_SIZE,
    overlap: pc?.overlap ?? DEFAULT_OVERLAP,
    contextualRetrieval: pc?.contextual_retrieval ?? false,
    textModel: pc?.text_model ?? undefined,
    imageModel: pc?.image_model ?? undefined,
    avatar: pc?.avatar ?? undefined,
  };
}

/** 将上传图片中心裁切为 64×64，避免把原图 data URL 写进知识库配置。 */
export function readAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const source = String(reader.result ?? '');
      const image = new Image();
      image.onerror = () => reject(new Error('decode'));
      image.onload = () => {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('canvas'));
          return;
        }
        const scale = Math.max(size / image.width, size / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(
          image,
          (size - width) / 2,
          (size - height) / 2,
          width,
          height,
        );
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

export function getInitialFields(kb: KnowledgeBase | null): {
  name: string;
  embedModel: string;
  textModel: string;
  imageModel: string;
  avatar?: string;
  config: ParserConfigForm;
} {
  const config = parseConfig(kb?.parserConfig);
  return {
    name: kb?.name ?? '',
    embedModel: kb?.embedModel ?? '',
    textModel: config.textModel ?? '',
    imageModel: config.imageModel ?? '',
    avatar: config.avatar ?? undefined,
    config,
  };
}


