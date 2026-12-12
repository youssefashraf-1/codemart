import { ApiError } from '../store';

export interface Explanation {
  title: string;
  hint: string;
}

/** Explains a failed request in terms of what the visitor can do next. */
export function explain(error: Error, missing = 'This record'): Explanation {
  const status = error instanceof ApiError ? error.status : -1;
  if (status === 0)
    return { title: 'Connection lost.', hint: 'Check your connection, then try again.' };
  if (status === 401 || status === 419)
    return { title: 'Your session has ended.', hint: 'Sign in again to continue.' };
  if (status === 403)
    return {
      title: 'This page is not available to your account.',
      hint: 'It belongs to another account or role.',
    };
  if (status === 404)
    return {
      title: missing + ' was not found.',
      hint: 'It may have been removed, or the link is mistyped.',
    };
  return { title: 'Something went wrong.', hint: 'CodeMart could not finish this request.' };
}
