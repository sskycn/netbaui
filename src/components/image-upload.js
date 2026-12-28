import { create } from '../core/dom.js';
import { button, control } from '../advanced/control.js';
import { uploader } from '../advanced/upload.js';
import { createImagePreview } from './image-preview.js';

export const createImageUpload = control('input[type=file]', (input, config, signal) => {
  if (config.concurrency != null && (!Number.isSafeInteger(config.concurrency) || config.concurrency < 1)) {
    throw new RangeError('Invalid concurrency');
  }
  const strip = create('div','nb-image-upload');
  input.after(strip);
  const preview = createImagePreview(strip, { bind: false });
  const local = new Map();
  let images = [];
  function thumbnail(item) {
    const trigger = button('', () => {
      const items = [...images, ...local.values()];
      preview.update({ images: items });
      preview.open(items.indexOf(item), trigger);
    }, 'Preview ' + item.alt);
    const img = create('img','');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = item.alt;
    img.onerror = () => { trigger.textContent = 'Preview unavailable'; };
    if (item.src) img.src = item.src;
    trigger.append(img);
    return trigger;
  }
  function update(items) {
    preview.update({ images: [] });
    images = [...items];
    strip.replaceChildren(...images.map(thumbnail));
  }
  const gallery = {
    add(entry) {
      const item = { src: URL.createObjectURL(entry.file), alt: entry.file.name };
      local.set(entry, item);
      entry.row.append(thumbnail(item));
    },
    remove(entry) {
      preview.update({ images: [] });
      URL.revokeObjectURL(local.get(entry).src);
      local.delete(entry);
    },
    update,
    destroy() { preview.destroy(); strip.remove(); images = []; }
  };
  config.accept ??= 'image/*';
  let upload;
  try {
    update(config.images ?? []);
    upload = uploader(input, config, signal, gallery);
  } catch (error) {
    gallery.destroy();
    throw error;
  }
  return {
    ...upload,
    getBaseline: () => [...images],
    setValue(value) {
      upload.clear();
      update(Array.isArray(value) ? value.filter(item => item?.src) : []);
    }
  };
});
