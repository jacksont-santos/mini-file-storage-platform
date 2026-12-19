export const MiB = 1024 * 1024;
export function bytes(value) {
  if (!value) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const power = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    units.length - 1,
  );
  return `${(value / 1024 ** power).toLocaleString('pt-BR', { maximumFractionDigits: power ? 1 : 0 })} ${units[power]}`;
}
export function plan(size, config) {
  if (size > config.maxFileSize)
    throw new Error(`O limite por arquivo é ${bytes(config.maxFileSize)}.`);
  // Keep the browser's per-part hashing memory bounded even if the API allows GiB parts.
  const maximum = Math.min(config.maxPartSize, 64 * MiB);
  const partSize = Math.max(
    config.minPartSize,
    Math.min(16 * MiB, maximum),
    Math.ceil(size / config.maxParts),
  );
  if (partSize > maximum)
    throw new Error(
      'Este arquivo exige partes maiores do que o limite de 64 MiB deste client. Use um cliente dedicado.',
    );
  return { partSize, expectedParts: Math.max(1, Math.ceil(size / partSize)) };
}
export async function sha256(blob) {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
export async function api(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(path, {
    method,
    signal,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error(
      Array.isArray(data.message)
        ? data.message.join('; ')
        : data.message || `HTTP ${response.status}`,
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
export function sendBytes(
  path,
  blob,
  { signal, checksum, onProgress = () => {} } = {},
) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', path);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (checksum) xhr.setRequestHeader('X-Checksum-Sha256', checksum);
    xhr.timeout = 30 * 60 * 1000;
    const abort = () => xhr.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', abort);
    xhr.upload.onprogress = (event) =>
      onProgress(Math.min(blob.size, event.loaded));
    xhr.onload = () => {
      cleanup();
      let data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else {
        const error = new Error(data.message || `HTTP ${xhr.status}`);
        error.status = xhr.status;
        reject(error);
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(
        new Error(
          'A conexão foi interrompida. Retome o upload para consultar as partes confirmadas.',
        ),
      );
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(
        new Error(
          'O envio demorou além do limite. Retome para tentar novamente.',
        ),
      );
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload pausado', 'AbortError'));
    };
    // The browser sets the exact Content-Length for a Blob. Do not set this forbidden header manually.
    xhr.send(blob);
  });
}

export class MultipartTransfer {
  constructor({
    file,
    bucketId,
    config,
    record,
    onSession,
    onProgress,
    onPhase,
    request = api,
    send = sendBytes,
  }) {
    Object.assign(this, {
      file,
      bucketId,
      config,
      record,
      onSession,
      onProgress,
      onPhase,
      request,
      send,
    });
    this.controller = new AbortController();
    this.confirmed = new Map();
    this.inflight = new Map();
    this.transmitted = 0;
    this.started = performance.now();
  }
  pause() {
    this.controller.abort();
  }
  progress() {
    const confirmed = [...this.confirmed.values()].reduce(
      (sum, part) => sum + part.size,
      0,
    );
    const sent =
      confirmed +
      [...this.inflight.values()].reduce((sum, size) => sum + size, 0);
    const seconds = (performance.now() - this.started) / 1000;
    this.onProgress({
      confirmed,
      sent: Math.min(this.file.size, sent),
      total: this.file.size,
      parts: this.confirmed.size,
      expectedParts: this.record.expectedParts,
      speed: seconds > 0 ? this.transmitted / seconds : 0,
    });
  }
  blob(number) {
    return this.file.slice(
      (number - 1) * this.record.partSize,
      number * this.record.partSize,
    );
  }
  async run() {
    const signal = this.controller.signal;
    if (!this.record) {
      const settings = plan(this.file.size, this.config);
      this.onPhase('Iniciando upload', 'Criando uma sessão para este arquivo.');
      // Do not abort initiation: persist the returned session even if the user paused.
      const session = await this.request(
        `/buckets/${this.bucketId}/multipart-uploads`,
        {
          method: 'POST',
          body: {
            key: this.file.name,
            originalName: this.file.name,
            contentType: this.file.type || 'application/octet-stream',
            expectedParts: settings.expectedParts,
          },
        },
      );
      this.record = {
        ...settings,
        id: session.id,
        bucketId: this.bucketId,
        name: this.file.name,
        size: this.file.size,
        lastModified: this.file.lastModified,
      };
      this.onSession(this.record);
    }
    signal.throwIfAborted();
    const session = await this.request(`/multipart-uploads/${this.record.id}`, {
      signal,
    });
    if (session.status === 'COMPLETED') {
      return this.request(
        `/buckets/${this.record.bucketId}/objects/${session.id}`,
        { signal },
      );
    }
    if (session.status !== 'PENDING')
      throw new Error(
        'Esta sessão foi cancelada. Descarte a sessão para iniciar outro envio.',
      );
    if (session.expectedParts !== this.record.expectedParts)
      throw new Error('A sessão salva não corresponde ao plano deste arquivo.');
    this.onPhase(
      'Verificando arquivo',
      'Conferindo a integridade das partes já confirmadas antes de retomar.',
    );
    for (const part of session.parts) {
      signal.throwIfAborted();
      const blob = this.blob(part.partNumber);
      if (blob.size !== part.size || (await sha256(blob)) !== part.checksum)
        throw new Error(
          'O arquivo selecionado é diferente do arquivo deste upload. Selecione o original ou cancele a sessão.',
        );
      this.confirmed.set(part.partNumber, part);
      this.progress();
    }
    this.started = performance.now();
    this.onPhase(
      'Enviando arquivo',
      'Até 3 partes em paralelo. Enviado não significa confirmado pelo storage.',
    );
    this.progress();
    const missing = Array.from(
      { length: this.record.expectedParts },
      (_, index) => index + 1,
    ).filter((part) => !this.confirmed.has(part));
    let cursor = 0;
    const worker = async () => {
      while (cursor < missing.length) {
        signal.throwIfAborted();
        const number = missing[cursor++];
        const blob = this.blob(number);
        const checksum = await sha256(blob);
        signal.throwIfAborted();
        const result = await this.send(
          `/multipart-uploads/${this.record.id}/parts/${number}`,
          blob,
          {
            signal,
            checksum,
            onProgress: (loaded) => {
              this.transmitted += Math.max(
                0,
                loaded - (this.inflight.get(number) || 0),
              );
              this.inflight.set(number, loaded);
              this.progress();
            },
          },
        ).catch(async (error) => {
          if (signal.aborted) throw error;
          // Resolve an ambiguous acknowledgement or a part already confirmed by another tab.
          const status = await this.request(
            `/multipart-uploads/${this.record.id}`,
            { signal },
          );
          const accepted = status.parts.find(
            (part) => part.partNumber === number,
          );
          if (accepted?.checksum === checksum && accepted.size === blob.size)
            return accepted;
          throw error;
        });
        if (result.checksum !== checksum || result.size !== blob.size)
          throw new Error('A integridade da parte não foi confirmada.');
        this.inflight.delete(number);
        this.confirmed.set(number, result);
        this.progress();
      }
    };
    let failure;
    await Promise.allSettled(
      Array.from(
        { length: Math.min(this.config.parallelism, missing.length) },
        () =>
          worker().catch((error) => {
            failure ??= error;
            this.controller.abort();
            throw error;
          }),
      ),
    );
    this.inflight.clear();
    this.progress();
    if (failure) throw failure;
    signal.throwIfAborted();
    this.onPhase(
      'Finalizando no servidor',
      'Todas as partes foram confirmadas. Montando o arquivo e verificando o SHA-256.',
      true,
    );
    // Completion can outlive a network response. A later run discovers COMPLETED or retries safely.
    return this.request(`/multipart-uploads/${this.record.id}/complete`, {
      method: 'POST',
    });
  }
}

export async function streamDownload(response, writable, onProgress, signal) {
  if (!response.ok)
    throw new Error(
      `Não foi possível baixar o arquivo (HTTP ${response.status}).`,
    );
  if (!response.body)
    throw new Error('Este navegador não disponibilizou o fluxo do arquivo.');
  const rawLength = response.headers.get('content-length');
  const total = rawLength === null ? null : Number(rawLength);
  const reader = response.body.getReader();
  let received = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      await writable.write(value); // disk backpressure: read only after the previous write.
      received += value.length;
      onProgress(received, total);
    }
    signal?.throwIfAborted();
    if (total !== null && received !== total)
      throw new Error('O download terminou antes de receber todos os bytes.');
    await writable.close();
    return received;
  } catch (error) {
    await reader.cancel().catch(() => {});
    await writable.abort().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
