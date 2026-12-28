import { control } from '../advanced/control.js';
import { uploader } from '../advanced/upload.js';

export const createUpload = control('input[type=file]', uploader);
