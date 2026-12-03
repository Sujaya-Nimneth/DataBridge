/**
 * Parse FastAPI error responses (including 422 details with "body → field" paths)
 * into a flat { fieldErrors, message } shape for forms.
 */
export function parseApiError(err, fallback = 'Check the fields and try again.') {
  const data = err?.response?.data;
  const details = Array.isArray(data?.details) ? data.details : [];
  const fieldErrors = {};
  const messages = [];

  for (const item of details) {
    const rawField = String(item?.field || '');
    const cleanField = rawField.replace(/^(body|query|path)\s*→\s*/, '');
    const msg = item?.message || 'Invalid value';
    if (cleanField) {
      fieldErrors[cleanField] = msg;
      messages.push(`${cleanField}: ${msg}`);
    } else {
      messages.push(msg);
    }
  }

  const message =
    messages.length > 0 ? messages.join('; ') : data?.message || data?.detail || fallback;

  return { fieldErrors, message };
}
