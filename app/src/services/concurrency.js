export class QueueError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "QueueError";
    this.code = code;
    this.statusCode = 503;
  }
}

export function createConcurrencyLimiter(optionsOrMax = 3) {
  const opts =
    typeof optionsOrMax === "number"
      ? { maxConcurrent: optionsOrMax }
      : (optionsOrMax || {});

  const limit = Math.max(1, Number(opts.maxConcurrent) || 3);
  const maxQueueLength =
    Number.isFinite(Number(opts.maxQueueLength)) && Number(opts.maxQueueLength) >= 0
      ? Number(opts.maxQueueLength)
      : Infinity;
  const queueTimeoutMs =
    Number.isFinite(Number(opts.queueTimeoutMs)) && Number(opts.queueTimeoutMs) > 0
      ? Number(opts.queueTimeoutMs)
      : 0;

  let active = 0;
  const queue = [];

  function acquire() {
    if (active < limit) {
      active += 1;
      return Promise.resolve();
    }

    if (queue.length >= maxQueueLength) {
      return Promise.reject(
        new QueueError(
          `Antrean run penuh (maksimal ${maxQueueLength} permintaan menunggu)`,
          "QUEUE_FULL"
        )
      );
    }

    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };

      if (queueTimeoutMs > 0) {
        entry.timer = setTimeout(() => {
          const idx = queue.indexOf(entry);
          if (idx !== -1) {
            queue.splice(idx, 1);
          }
          reject(
            new QueueError(
              `Waktu tunggu antrean habis setelah ${queueTimeoutMs}ms`,
              "QUEUE_TIMEOUT"
            )
          );
        }, queueTimeoutMs);
        entry.timer.unref?.();
      }

      queue.push(entry);
    });
  }

  function release() {
    const next = queue.shift();
    if (next) {
      if (next.timer) {
        clearTimeout(next.timer);
        next.timer = null;
      }
      next.resolve();
    } else {
      active = Math.max(0, active - 1);
    }
  }

  function getStats() {
    return { active, queued: queue.length, limit, maxQueueLength, queueTimeoutMs };
  }

  return { acquire, release, getStats };
}
