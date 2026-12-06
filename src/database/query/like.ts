/** Escapes LIKE wildcards so user input matches literally inside `%…%`. */
export const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, '\\$&');
