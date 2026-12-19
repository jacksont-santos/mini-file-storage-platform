import {
  api,
  bytes,
  plan,
  sendBytes,
  MultipartTransfer,
  streamDownload,
} from './transfers.js';

const $ = (id) => document.getElementById(id);
const sessionKey = 'mini-s3:multipart:v1';
let config,
  selectedFile,
  record,
  runner,
  busy = false,
  finalizing = false;
let page = 1,
  totalPages = 1,
  listVersion = 0,
  downloadController;
let emptyController;
function notice(message, error = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = !message;
}
function saveSession(value) {
  record = value;
  try {
    value
      ? localStorage.setItem(sessionKey, JSON.stringify(value))
      : localStorage.removeItem(sessionKey);
  } catch {
    if (value)
      notice(
        'Este navegador não salvou a sessão localmente. Mantenha esta página aberta para retomar.',
      );
  }
}
function restoreSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey));
    if (
      saved &&
      /^[0-9a-f-]{36}$/i.test(saved.id) &&
      /^[0-9a-f-]{36}$/i.test(saved.bucketId) &&
      typeof saved.name === 'string' &&
      Number.isSafeInteger(saved.size) &&
      saved.size > 0 &&
      Number.isSafeInteger(saved.partSize) &&
      saved.partSize > 0 &&
      saved.partSize <= 64 * 1024 * 1024 &&
      Number.isInteger(saved.expectedParts) &&
      saved.expectedParts === Math.ceil(saved.size / saved.partSize)
    )
      record = saved;
  } catch {
    /* No usable saved session. */
  }
}
function controls() {
  $('bucket').disabled = busy || !!record || !config;
  $('new-bucket').disabled = busy || !!record || !config;
  $('file').disabled = busy || !config;
  $('upload').disabled = busy || !selectedFile || !$('bucket').value || !config;
  $('upload').textContent = record ? 'Retomar upload ↗' : 'Enviar arquivo ↗';
  $('pause').hidden = !busy || finalizing;
  $('pause').disabled = !runner && !emptyController;
  $('cancel-upload').hidden = !record || busy;
  $('refresh').disabled = !$('bucket').value;
  $('resume-hint').hidden = !record;
  if (record)
    $('resume-hint').textContent =
      `Upload salvo: ${record.name} (${bytes(record.size)}). Selecione o mesmo arquivo para retomar. As partes confirmadas serão verificadas antes de continuar.`;
  $('previous').disabled = page <= 1;
  $('next').disabled = page >= totalPages;
}
function progress({ sent, confirmed, total, parts, expectedParts, speed }) {
  const percent = total ? (sent / total) * 100 : 100;
  const confirmedPercent = total ? (confirmed / total) * 100 : 100;
  $('upload-bar').value = percent;
  $('upload-bar').textContent = `${Math.floor(percent)}%`;
  $('upload-percent').textContent = `${Math.floor(percent)}%`;
  $('upload-bytes').textContent = `${bytes(sent)} / ${bytes(total)} enviados`;
  $('upload-rate').textContent = speed > 0 ? `${bytes(speed)}/s` : '—';
  $('confirmed-bar').value = confirmedPercent;
  $('confirmed-bar').textContent = `${Math.floor(confirmedPercent)}%`;
  $('confirmed-percent').textContent = `${Math.floor(confirmedPercent)}%`;
  $('confirmed-label').textContent =
    `${parts} de ${expectedParts} partes confirmadas`;
}
function phase(title, detail, completing = false) {
  $('upload-status').textContent = title;
  $('upload-detail').textContent = detail;
  finalizing = completing;
  controls();
}
function selectFile(file) {
  if (!file || busy) return;
  if (
    record &&
    (file.name !== record.name ||
      file.size !== record.size ||
      file.lastModified !== record.lastModified)
  ) {
    notice(
      'Selecione o arquivo original do upload salvo, ou cancele essa sessão antes de escolher outro.',
      true,
    );
    return;
  }
  try {
    const settings = record || plan(file.size, config);
    selectedFile = file;
    $('file-label').textContent = file.name;
    $('file-description').textContent =
      `${bytes(file.size)} · ${file.type || 'Arquivo binário'}`;
    $('upload-plan').textContent = file.size
      ? `${settings.expectedParts} partes · até ${bytes(settings.partSize)} cada · 3 em paralelo`
      : 'Arquivo vazio · envio direto';
    notice('');
    controls();
  } catch (error) {
    selectedFile = null;
    controls();
    notice(error.message, true);
  }
}
async function loadBuckets(preferred) {
  const buckets = await api('/buckets');
  $('bucket').replaceChildren();
  if (!buckets.length)
    $('bucket').append(new Option('Crie um bucket para começar', ''));
  for (const bucket of buckets)
    $('bucket').append(new Option(bucket.name, bucket.id));
  if (preferred && buckets.some((bucket) => bucket.id === preferred))
    $('bucket').value = preferred;
  if (record && !buckets.some((bucket) => bucket.id === record.bucketId)) {
    saveSession(null);
    notice(
      'O bucket da sessão salva não existe mais. Você pode iniciar um novo envio.',
      true,
    );
  }
  controls();
  await loadFiles();
}
async function loadFiles() {
  const version = ++listVersion;
  const bucketId = $('bucket').value;
  if (!bucketId) {
    $('file-list').replaceChildren();
    $('files-summary').textContent =
      'Crie um destino para guardar seus arquivos.';
    return;
  }
  try {
    const result = await api(
      `/buckets/${bucketId}/objects?page=${page}&limit=10`,
    );
    if (version !== listVersion) return;
    if (page > Math.max(1, result.totalPages)) {
      page = Math.max(1, result.totalPages);
      return loadFiles();
    }
    totalPages = result.totalPages;
    $('files-summary').textContent =
      `${result.total} ${result.total === 1 ? 'arquivo' : 'arquivos'} neste destino`;
    $('file-list').replaceChildren();
    if (!result.items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Ainda não há arquivos aqui. Envie o primeiro acima.';
      $('file-list').append(empty);
    }
    for (const object of result.items) {
      const row = document.createElement('div');
      row.className = 'file-row';
      const icon = document.createElement('span');
      icon.className = 'file-glyph';
      icon.textContent = '↓';
      icon.setAttribute('aria-hidden', 'true');
      const meta = document.createElement('div');
      meta.className = 'file-meta';
      const name = document.createElement('p');
      name.className = 'file-name';
      name.textContent = object.key;
      const info = document.createElement('p');
      info.className = 'file-details';
      info.textContent = `${bytes(object.size)} · ${new Date(object.createdAt).toLocaleDateString('pt-BR')}`;
      meta.append(name, info);
      const button = document.createElement('button');
      button.className = 'button secondary';
      button.textContent = 'Baixar ↓';
      button.setAttribute('aria-label', `Baixar ${object.key}`);
      button.addEventListener('click', () => download(object));
      const actions = document.createElement('div');
      actions.className = 'download-actions';
      actions.append(button);
      if (typeof window.showSaveFilePicker === 'function') {
        const native = document.createElement('a');
        native.className = 'native-download';
        native.href = `/buckets/${object.bucketId}/objects/${object.id}/download`;
        native.download = object.originalName;
        native.textContent = 'Pelo navegador';
        native.setAttribute(
          'aria-label',
          `Baixar ${object.key} pelo navegador`,
        );
        native.addEventListener('click', () =>
          notice('Acompanhe este download no gerenciador do navegador.'),
        );
        actions.append(native);
      }
      row.append(icon, meta, actions);
      $('file-list').append(row);
    }
    $('page').textContent = `Página ${page} de ${Math.max(1, totalPages)}`;
    controls();
  } catch (error) {
    if (version === listVersion)
      notice(`Não foi possível listar os arquivos: ${error.message}`, true);
  }
}
async function upload() {
  if (busy || !selectedFile) return;
  busy = true;
  finalizing = false;
  notice('');
  $('upload-progress').hidden = false;
  progress({
    sent: 0,
    confirmed: 0,
    total: selectedFile.size,
    parts: 0,
    expectedParts:
      record?.expectedParts || plan(selectedFile.size, config).expectedParts,
    speed: 0,
  });
  controls();
  try {
    let object;
    if (!selectedFile.size) {
      emptyController = new AbortController();
      phase(
        'Enviando arquivo vazio',
        'Confirmando a criação do arquivo no servidor.',
      );
      object = await sendBytes(
        `/buckets/${$('bucket').value}/objects?key=${encodeURIComponent(selectedFile.name)}&originalName=${encodeURIComponent(selectedFile.name)}&contentType=${encodeURIComponent(selectedFile.type || 'application/octet-stream')}`,
        selectedFile,
        { signal: emptyController.signal },
      );
    } else {
      runner = new MultipartTransfer({
        file: selectedFile,
        bucketId: $('bucket').value,
        config,
        record,
        onSession: (value) => {
          saveSession(value);
          controls();
        },
        onProgress: progress,
        onPhase: phase,
      });
      controls();
      object = await runner.run();
    }
    const count = record?.expectedParts || 1;
    progress({
      sent: object.size,
      confirmed: object.size,
      total: object.size,
      parts: count,
      expectedParts: count,
      speed: 0,
    });
    saveSession(null);
    phase(
      'Upload concluído',
      'Integridade verificada. Arquivo pronto para download.',
    );
    notice(`${object.originalName} enviado com sucesso.`);
    selectedFile = null;
    $('file').value = '';
    $('file-label').textContent = 'Escolha outro arquivo ou arraste aqui';
    $('file-description').textContent =
      'O arquivo é enviado em partes, sem carregar tudo na memória.';
    $('upload-plan').textContent = 'Pronto para o próximo arquivo.';
    page = 1;
    await loadFiles();
  } catch (error) {
    phase(
      error.name === 'AbortError' ? 'Upload pausado' : 'Upload interrompido',
      record
        ? 'A sessão foi preservada. Retome para consultar as partes confirmadas e continuar.'
        : 'Você pode tentar enviar novamente.',
    );
    if (error.name !== 'AbortError')
      notice(
        error.status === 409
          ? 'O nome já existe no destino ou a sessão está ocupada. Para um arquivo novo, renomeie-o ou escolha outro bucket. Para retomar, aguarde e tente novamente.'
          : error.message,
        true,
      );
  } finally {
    busy = false;
    runner = null;
    emptyController = null;
    finalizing = false;
    controls();
  }
}
async function cancelUpload() {
  if (!record || busy) return;
  busy = true;
  controls();
  notice('');
  try {
    const state = await api(`/multipart-uploads/${record.id}`);
    if (state.status === 'PENDING')
      await api(`/multipart-uploads/${record.id}`, { method: 'DELETE' });
    saveSession(null);
    phase(
      state.status === 'COMPLETED' ? 'Upload já concluído' : 'Upload cancelado',
      'Você pode iniciar um novo envio.',
    );
    await loadFiles();
  } catch (error) {
    if (error.status === 404) {
      saveSession(null);
      notice('A sessão não existe mais. Você pode iniciar outro upload.');
    } else
      notice(
        'Não foi possível cancelar agora. Uma parte pode estar sendo finalizada; aguarde e tente novamente.',
        true,
      );
  } finally {
    busy = false;
    controls();
  }
}
async function download(object) {
  if (downloadController) {
    notice('Aguarde o download atual terminar ou cancele-o.');
    return;
  }
  const url = `/buckets/${object.bucketId}/objects/${object.id}/download`;
  if (typeof window.showSaveFilePicker !== 'function') {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = object.originalName;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    notice(
      'Download enviado ao navegador. Acompanhe o progresso no gerenciador de downloads.',
    );
    return;
  }
  downloadController = new AbortController();
  const signal = downloadController.signal;
  let writable;
  try {
    // Must be called directly from the click: browsers require a user gesture.
    const handle = await window.showSaveFilePicker({
      suggestedName: object.originalName.replace(/[\\/:*?"<>|]/g, '_'),
    });
    writable = await handle.createWritable();
    $('download-progress').hidden = false;
    $('cancel-download').hidden = false;
    $('download-status').textContent = `Baixando ${object.originalName}`;
    $('download-bar').value = 0;
    $('download-percent').textContent = '0%';
    $('download-bytes').textContent = `0 B / ${bytes(object.size)}`;
    $('download-rate').textContent = '—';
    const started = performance.now();
    const response = await fetch(url, { signal });
    await streamDownload(
      response,
      writable,
      (received, total) => {
        const elapsed = (performance.now() - started) / 1000;
        if (total === null) {
          $('download-bar').removeAttribute('value');
          $('download-percent').textContent = '…';
        } else {
          const percentage = total ? (received / total) * 100 : 100;
          $('download-bar').value = percentage;
          $('download-percent').textContent = `${Math.floor(percentage)}%`;
        }
        $('download-bytes').textContent =
          `${bytes(received)}${total === null ? '' : ` / ${bytes(total)}`} gravados`;
        $('download-rate').textContent =
          elapsed > 0 ? `${bytes(received / elapsed)}/s` : '—';
      },
      signal,
    );
    $('download-status').textContent = 'Download concluído';
    $('download-bar').value = 100;
    $('download-percent').textContent = '100%';
    notice(`${object.originalName} salvo no computador.`);
  } catch (error) {
    if (writable) await writable.abort().catch(() => {});
    $('download-status').textContent =
      error.name === 'AbortError'
        ? 'Download cancelado'
        : 'Download interrompido';
    if (error.name !== 'AbortError')
      notice(
        `${error.message} Se o navegador bloquear a gravação em disco, abra o client em uma janela normal.`,
        true,
      );
  } finally {
    downloadController = null;
    $('cancel-download').hidden = true;
  }
}
$('file').addEventListener('change', (event) =>
  selectFile(event.target.files[0]),
);
for (const event of ['dragenter', 'dragover'])
  $('dropzone').addEventListener(event, (e) => {
    e.preventDefault();
    if (!busy) $('dropzone').classList.add('dragover');
  });
for (const event of ['dragleave', 'drop'])
  $('dropzone').addEventListener(event, (e) => {
    e.preventDefault();
    $('dropzone').classList.remove('dragover');
  });
$('dropzone').addEventListener('drop', (event) => {
  if (config && !busy) selectFile(event.dataTransfer.files[0]);
});
$('upload').addEventListener('click', upload);
$('pause').addEventListener('click', () => {
  runner?.pause();
  emptyController?.abort();
});
$('cancel-upload').addEventListener('click', cancelUpload);
$('cancel-download').addEventListener('click', () =>
  downloadController?.abort(),
);
$('refresh').addEventListener('click', loadFiles);
$('bucket').addEventListener('change', () => {
  page = 1;
  loadFiles();
  controls();
});
$('previous').addEventListener('click', () => {
  page--;
  loadFiles();
});
$('next').addEventListener('click', () => {
  page++;
  loadFiles();
});
$('new-bucket').addEventListener('click', () => {
  $('bucket-form').hidden = false;
  $('bucket-name').focus();
});
$('close-bucket').addEventListener('click', () => {
  $('bucket-form').hidden = true;
});
$('bucket-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const bucket = await api('/buckets', {
      method: 'POST',
      body: { name: $('bucket-name').value.trim() },
    });
    $('bucket-form').hidden = true;
    $('bucket-name').value = '';
    page = 1;
    await loadBuckets(bucket.id);
    notice('Destino criado. Selecione seu arquivo.');
  } catch (error) {
    notice(
      error.status === 409
        ? 'Já existe um bucket com esse nome.'
        : error.message,
      true,
    );
  } finally {
    button.disabled = false;
  }
});
window.addEventListener('beforeunload', (event) => {
  if (busy || downloadController) {
    event.preventDefault();
    event.returnValue = '';
  }
});
async function init() {
  try {
    config = await api('/client/config');
    restoreSession();
    $('connection').textContent = '● Serviço conectado';
    $('download-support').textContent =
      typeof window.showSaveFilePicker === 'function'
        ? 'Download com progresso e gravação em disco.'
        : 'Downloads acompanhados pelo navegador.';
    if (record) {
      $('upload-progress').hidden = false;
      phase('Upload salvo', 'Selecione o arquivo original para retomar.');
    }
    await loadBuckets(record?.bucketId);
    controls();
  } catch (error) {
    $('connection').textContent = 'Serviço indisponível';
    notice(
      `Não foi possível conectar: ${error.message}. Recarregue a página para tentar novamente.`,
      true,
    );
  }
}
init();
