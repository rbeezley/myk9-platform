/**
 * The build targets Safari 14.1, so older iPads are supported. esbuild lowers syntax but adds no
 * missing APIs; these are the ones the app and its libraries call bare that Safari only gained in 15.4
 * (MYK9-3543).
 * Each is installed only where the browser lacks it. start.ts imports this first.
 */

/** RFC 4122 version 4, from `getRandomValues`, which every supported browser has. */
function randomUUID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function at<T>(this: ArrayLike<T>, index: number): T | undefined {
  const offset = Math.trunc(index) || 0;
  return this[offset < 0 ? this.length + offset : offset];
}

function findLast<T>(
  this: ArrayLike<T>,
  test: (value: T, index: number, array: unknown) => unknown,
  thisArg?: unknown
): T | undefined {
  for (let index = this.length - 1; index >= 0; index--) {
    const value = this[index] as T;
    if (test.call(thisArg, value, index, this)) return value;
  }
  return undefined;
}

function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * Before 15.4 `abort(reason)` drops the reason and `signal.reason` is undefined, so a timeout
 * reads as a cancellation. `fetch` still rejects with a plain `AbortError` there; code that needs
 * the reason from a fetch reads `signal.reason` (see readDeadlineFetch).
 */
function keepAbortReasons(): void {
  if (typeof AbortSignal === 'undefined' || 'reason' in AbortSignal.prototype) return;
  const abort = AbortController.prototype.abort;
  AbortController.prototype.abort = function (this: AbortController, reason?: unknown) {
    if (!this.signal.aborted) {
      // Set before the native call, so abort listeners already see it.
      Object.defineProperty(this.signal, 'reason', {
        configurable: true,
        value: reason === undefined ? new DOMException('Aborted', 'AbortError') : reason,
      });
    }
    abort.call(this);
  };
}

function define(target: object, name: string, value: unknown): void {
  if (name in target) return;
  Object.defineProperty(target, name, { configurable: true, writable: true, value });
}

export function installOldSafariFallbacks(): void {
  keepAbortReasons();
  if (typeof crypto !== 'undefined') define(crypto, 'randomUUID', randomUUID);
  const typedArray = Object.getPrototypeOf(Int8Array) as { prototype: object };
  for (const target of [Array.prototype, String.prototype, typedArray.prototype]) {
    define(target, 'at', at);
  }
  define(Array.prototype, 'findLast', findLast);
  define(Object, 'hasOwn', hasOwn);
}

installOldSafariFallbacks();
