// 메모 폴더 안의 첨부 파일을 화면에 보여주기 위한 주소 변환.
// 파일에는 "attachments/a.png" 처럼 상대 경로로 저장하고, 화면에서만 memoking:// 주소로 바꾼다.
// (안드로이드는 window.memoking.vaultBase 로 자기 주소를 알려 준다)

export function vaultUrl(src) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return src; // http:, data:, blob: 는 그대로
  // 비밀 폴더의 잠근 첨부: 휴대폰은 연 동안 풀어 둔 blob 주소 (vault-secret.js), PC 는 아래 memoking://vault/secret-file/… 를 Rust 가 메모리에서 풀어 준다 (잠기면 404)
  if (String(src).startsWith('secret-file/') && globalThis.memoking?.secretUrl) return globalThis.memoking.secretUrl(src) || '';
  let decoded = src;
  try {
    decoded = decodeURI(src);
  } catch {
    // 이미 디코딩된 경로
  }
  const base = globalThis.memoking?.vaultBase ?? 'memoking://vault/';
  return `${base}${decoded.split('/').map(encodeURIComponent).join('/')}`;
}

// 메모 안 사진은 화면에 맞게 줄인 그림으로 (PC Rust 판의 memoking 주소 ?thumb=폭 — 원본이 그보다 작으면 원본).
//   휴대폰 사진(1,200만 화소)을 창마다 통째로 풀지 않게. 크게 보기 · 복사 · 저장 · 돌리기는 원본(fullUrl · vaultUrl)
let imageThumb = 0;
/** 이 창의 메모 안 사진을 줄여 보인다 (긴 변 w px) — PC 메모 창만 부른다 (인쇄 · PDF 저장 · 휴대폰은 원본) */
export const useImageThumbs = (w) => void (imageThumb = Math.round(w));
/** 메모 안에 보일 사진 주소 */
export const shownUrl = (src) => (imageThumb && !String(src).startsWith('secret-file/') && /\.(jpe?g|png|webp|bmp)$/i.test(src) ? `${vaultUrl(src)}?thumb=${imageThumb}` : vaultUrl(src));
/** 작은 자리(사진 줄의 썸네일 등)에 보일 주소 — 줄인 그림을 쓰는 창이면 폭 w 로 */
export const smallUrl = (url, src, w) => (imageThumb && !String(src).startsWith('secret-file/') && /\.(jpe?g|png|webp|bmp)$/i.test(src) ? `${url}?thumb=${w}` : url);
/** 줄인 그림 주소 → 원본 주소 (다시 부른 표시 retry= 도 뺀다) */
export const fullUrl = (url) => String(url).replace(/[?&](?:thumb|retry)=\d+/g, '');

// 아직 없는 첨부: 다른 기기에서 메모 글이 그림 파일보다 먼저 동기화되면 그림이 깨진 채로 남았다 (휴대폰에서 주석 넣은 PDF 썸네일 등).
//   깨지면 잠시 뒤 몇 번 다시 부른다 (3초 … 3분) — 파일이 오면 저절로 보인다. 같은 주소는 실패가 남아 있을 수 있어 retry= 를 붙인다
const RETRY_SEC = [3, 8, 20, 45, 90, 180];
/** @param {HTMLImageElement} img @param {(broken: boolean) => void} mark 깨짐 표시 (다시 보이면 false) */
export function retryBrokenImage(img, mark) {
  let n = 0;
  img.addEventListener('load', () => mark(false));
  img.addEventListener('error', () => {
    mark(true);
    const url = img.src.replace(/[?&]retry=\d+/, '');
    if (/^(data|blob):/.test(url) || n >= RETRY_SEC.length) return;
    const wait = RETRY_SEC[n++] * 1000;
    setTimeout(() => {
      if (img.isConnected && img.src.replace(/[?&]retry=\d+/, '') === url) img.src = `${url}${url.includes('?') ? '&' : '?'}retry=${n}`;
    }, wait);
  });
}

const MIME_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp',
  'image/svg+xml': 'svg', 'image/avif': 'avif',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/aac': 'aac', 'audio/flac': 'flac',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/ogg': 'ogv', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v',
  'video/x-matroska': 'mkv', 'application/pdf': 'pdf', 'text/plain': 'txt',
};

// 넣으려는 파일의 종류: 이미지·소리·동영상은 화면에 바로 보이고/재생되며, 그 밖은 파일 칩(링크)이 된다.
export function mediaKind(file) {
  const type = file.type.split(';')[0];
  if (/^image\/(png|jpeg|gif|webp|bmp|svg\+xml|avif)$/.test(type)) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (/^video\/(mp4|webm|ogg|quicktime|x-m4v|x-matroska)$/.test(type)) return 'video';
  if (/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name)) return 'image';
  if (/\.(weba|ogg|oga|opus|mp3|m4a|aac|wav|flac)$/i.test(file.name)) return 'audio';
  if (/\.(mp4|m4v|mov|ogv|mkv|webm)$/i.test(file.name)) return 'video';
  return 'file';
}

export function fileExtension(file) {
  const fromName = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1];
  return (fromName ?? MIME_EXT[file.type.split(';')[0]] ?? 'bin').toLowerCase();
}

export function baseName(fileName) {
  return fileName.replace(/\.[^.]+$/, '');
}
