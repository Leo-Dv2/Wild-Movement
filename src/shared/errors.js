/** Error con código estable y mensaje legible para el usuario (en español). */
export class AppError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}
