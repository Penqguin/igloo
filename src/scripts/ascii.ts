const ASCII_RAMP = ' .:-=+*#%@';

function loadImageForAscii(imgEl: HTMLImageElement, src: string): Promise<HTMLImageElement> {
  if (imgEl.complete && imgEl.naturalWidth > 0) {
    return Promise.resolve(imgEl);
  }
  return new Promise((resolve, reject) => {
    const loader = new Image();
    loader.decoding = 'async';
    loader.onload = () => {
      if (loader.naturalWidth > 0) resolve(loader);
      else reject(new Error('Image has zero dimensions'));
    };
    loader.onerror = () => reject(new Error('Image failed to load'));
    loader.src = src;
  });
}

export async function renderAsciiFromImg(
  imgEl: HTMLImageElement,
  src: string,
  targetPre: HTMLElement,
  square = false
): Promise<boolean> {
  try {
    const source = await loadImageForAscii(imgEl, src);
    const cols = 72;
    // Match object-fit: cover on the square profile frame.
    const { naturalWidth: w, naturalHeight: h } = source;
    const width = square ? Math.min(w, h) : w;
    const height = square ? width : h;
    const aspect = height / width;
    const rows = Math.max(18, Math.min(96, Math.round(cols * aspect * 0.52)));
    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      targetPre.textContent = '[canvas unavailable]';
      return false;
    }
    ctx.drawImage(source, (w - width) / 2, (h - height) / 2, width, height, 0, 0, cols, rows);
    const { data } = ctx.getImageData(0, 0, cols, rows);
    const lines: string[] = [];
    for (let y = 0; y < rows; y++) {
      let line = '';
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        const chIdx = Math.min(ASCII_RAMP.length - 1, Math.floor(lum * ASCII_RAMP.length));
        line += ASCII_RAMP[chIdx];
      }
      lines.push(line);
    }
    targetPre.style.setProperty('--cols', String(cols));
    targetPre.style.setProperty('--rows', String(rows));
    targetPre.textContent = lines.join('\n');
    return true;
  } catch {
    targetPre.textContent = '[unable to convert image to ASCII]';
    return false;
  }
}
