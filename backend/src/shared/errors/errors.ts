export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export const unauthorized = (message = 'Log in to continue.') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have access to this.');
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `This ${what} does not exist.`);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
