export const MAX_UPLOAD_SIZE_BYTES = Number(import.meta.env?.VITE_MAX_UPLOAD_SIZE_BYTES || 20 * 1024 * 1024);

export function validateUpload(file) {
  if (!file) return '';
  if (!/\.(pdf|png|jpe?g)$/i.test(file.name)) {
    return 'Підтримуються лише файли PDF, PNG, JPG та JPEG.';
  }
  if (file.size === 0) return 'Файл порожній.';
  if (file.size > MAX_UPLOAD_SIZE_BYTES) return `Розмір файлу не може перевищувати ${MAX_UPLOAD_SIZE_BYTES / 1024 / 1024} МБ.`;
  return '';
}
