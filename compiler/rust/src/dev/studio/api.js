// Project-owned adapter. Add authentication and application-specific error handling here.
import { requestHttp } from '@netba/ui/dist/data/response.js';

export async function request(options) {
  return requestHttp(options);
}
