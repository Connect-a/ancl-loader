import { spine } from '@/vendor/spine-ts/3.7/spine-player';
import '@/vendor/spine-ts/3.7/spine-player.css';

type Disposable = { dispose(): void };

type SpinePlayerInternals = {
  dom?: HTMLElement;
  context?: { gl: WebGLRenderingContext };
  sceneRenderer?: Disposable;
  assetManager?: Disposable;
  cancelId: number;
};

// HACK: SpinePlayer(3.7)は止める手段を持たず、描画のループとdocumentのリスナーが残り続ける。
// 移植物を変えずに止めるため、内部の関数（drawFrame・setupInput）を差し替える。
export class SpinePlayerWrapper {
  readonly #player: spine.SpinePlayer;
  readonly #documentListeners = new AbortController();
  readonly #resizeHandler: typeof window.onresize = null;
  #isDisposed = false;

  constructor(parent: HTMLElement, config: Partial<spine.SpinePlayerConfig>) {
    const previousResizeHandler = window.onresize;
    this.#player = new spine.SpinePlayer(parent, config as spine.SpinePlayerConfig);
    if (window.onresize !== previousResizeHandler) this.#resizeHandler = window.onresize;
    this.#guardDrawFrame();
    this.#guardSetupInput();
  }

  dispose(): void {
    if (this.#isDisposed) return;
    this.#isDisposed = true;
    this.#documentListeners.abort();
    if (this.#resizeHandler && window.onresize === this.#resizeHandler) window.onresize = null;
    const internals = this.#player as unknown as SpinePlayerInternals;
    clearTimeout(internals.cancelId);
    internals.sceneRenderer?.dispose();
    internals.assetManager?.dispose();
    internals.context?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    internals.dom?.remove();
  }

  // NOTE: 次のフレームの予約はdrawFrameの中で行われるので、呼ばなければループが切れる。
  #guardDrawFrame(): void {
    const player = this.#player;
    const drawFrame = player.drawFrame;
    player.drawFrame = (requestNextFrame) => {
      if (this.#isDisposed) return;
      drawFrame.call(player, requestNextFrame);
    };
  }

  // HACK: setupInputはdocumentに無名のリスナーを足すので、後から外せない。
  // 実行の間だけdocument.addEventListenerを差し替え、中断の信号を付けて登録させる。
  #guardSetupInput(): void {
    const player = this.#player;
    const setupInput = player.setupInput;
    const { signal } = this.#documentListeners;
    player.setupInput = () => {
      document.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) =>
        EventTarget.prototype.addEventListener.call(document, type, listener, { signal })) as typeof document.addEventListener;
      try {
        setupInput.call(player);
      } finally {
        Reflect.deleteProperty(document, 'addEventListener');
      }
    };
  }
}
