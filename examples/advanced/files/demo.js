import { createUpload, createImageUpload, createImagePreview } from '../../../dist/netbaui-files.min.js';
import { simulate, wait } from '../data.js';
import { landscape } from '../image.js';

let fail = true;
const docs = createUpload('#docs', { maxFiles: 5, maxSize: 5 * 1024 * 1024, concurrency: 2,
  async upload(file, context) {
    if (fail) { fail = false; await wait(800); throw Error('Simulated failure'); }
    return simulate(file, context);
  }
});
document.querySelector('#sample').onclick = () => docs.add(['Survey','Readings','Site notes'].map(name => new File(['demo'], name + '.txt')));
const photos = createImageUpload('#photos', { maxFiles: 4, upload: simulate });
const images = [landscape('South meadow','#409776'), landscape('North ridge','#b39840')];
document.querySelector('#images').onclick = () => photos.add(images);
createImagePreview('#preview', { images });
