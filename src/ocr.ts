import { join } from 'node:path';
import { access } from 'node:fs/promises';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { extractWords, type Tile, type Word } from './indexer';

// Serialize tiles from different tabs so a single model can serve the entire window.
export class OcrService {
  private worker?: Worker;
  private queue: Promise<void> = Promise.resolve();
  private idle?: NodeJS.Timeout;
  private disposed = false;
  private progress?: (value: number) => void;

  constructor(private readonly dir: string) {}

  private async initialize() {
    const langPath = join(this.dir, 'data');
    const workerPath = join(this.dir, 'ocr-worker.cjs');
    await Promise.all([workerPath, ...['eng', 'chi_sim'].map(lang =>
      join(langPath, lang + '.traineddata.gz'))].map(path => access(path)));
    // Tesseract reports language initialization failures through its error callback.
    const worker = await new Promise<Worker>((resolve, reject) => {
      createWorker('eng+chi_sim', OEM.LSTM_ONLY, {
        workerPath, langPath, cacheMethod: 'none',
        logger: m => {
          if (m.status === 'recognizing text') this.progress?.(m.progress);
        },
        errorHandler: reject,
      }).then(resolve, reject);
    });
    if (this.disposed) {
      await worker.terminate();
      throw new Error('Closed');
    }
    this.worker = worker;
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '200' });
    return worker;
  }

  recognize(image: Buffer, tile: Tile, progress: (n: number) => void, alive: () => boolean): Promise<Word[]> {
    const task = this.queue.then(async () => {
      if (this.disposed || !alive()) return [];
      clearTimeout(this.idle);
      this.progress = progress;
      try {
        const worker = this.worker ?? await this.initialize();
        const { data } = await worker.recognize(image, {}, { blocks: true });
        if (data.blocks?.length || !alive()) return extractWords(data.blocks, tile);
        // Sparse layout analysis can drop a lone short label or isolated glyph.
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        const retry = await worker.recognize(image, {}, { blocks: true });
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
        return extractWords(retry.data.blocks, tile);
      } catch (error) {
        this.release();
        throw error;
      } finally {
        this.progress = undefined;
        if (!this.disposed) this.idle = setTimeout(() => this.release(), 60000);
      }
    });
    this.queue = task.then(() => {}, () => {});
    return task;
  }

  private release() {
    clearTimeout(this.idle);
    void this.worker?.terminate();
    this.worker = undefined;
  }

  dispose() {
    this.disposed = true;
    this.release();
  }
}
