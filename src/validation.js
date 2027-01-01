/**
 * Input validation for auth payloads.
 *
 * Every rule returns a structured error with a stable machine-readable code,
 * mirroring the error-code convention the Flutter client already uses.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export class ValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
    this.status = 400;
  }
}

/** Trims and lowercases an email, rejecting anything malformed. */
export function validateEmail(raw) {
  if (typeof raw !== 'string') {
    throw new ValidationError('invalid_email', 'Email must be a string.');
  }
  const email = raw.trim().toLowerCase();
  if (email.length === 0) {
    throw new ValidationError('invalid_email', 'Email is required.');
  }
  if (email.length > 320) {
    throw new ValidationError('invalid_email', 'Email is too long.');
  }
  if (!EMAIL_PATTERN.test(email)) {
    throw new ValidationError('invalid_email', 'Email address is not valid.');
  }
  return email;
}

/** Validates a password against the configured length policy. */
export function validatePassword(raw, { minLength, maxLength }) {
  if (typeof raw !== 'string') {
    throw new ValidationError('invalid_password', 'Password must be a string.');
  }
  if (raw.length < minLength) {
    throw new ValidationError(
      'password_too_short',
      `Password must be at least ${minLength} characters.`,
    );
  }
  if (raw.length > maxLength) {
    throw new ValidationError(
      'password_too_long',
      `Password must be at most ${maxLength} characters.`,
    );
  }
  return raw;
}

/** Display names are optional; an empty string becomes null. */
export function validateDisplayName(raw) {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('invalid_display_name', 'Display name must be a string.');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > 80) {
    throw new ValidationError(
      'invalid_display_name',
      'Display name must be at most 80 characters.',
    );
  }
  return trimmed;
}
