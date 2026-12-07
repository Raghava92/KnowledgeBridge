import { AxiosError } from 'axios';

/** An Axios failure with a status and JSON body, as the sign-in endpoints answer. */
export function axiosFailure(status: number, data: unknown): AxiosError {
  const error = new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: {} } as never,
    data,
  });
  return error;
}
