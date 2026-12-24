import { getApiUrl } from "./runtimeConfig";

const REQUEST_TIMEOUT_MS = 15_000;

/** Carries a message that can be shown to the player. */
export class ApiError extends Error {
  constructor(
    message: string,
    /** 0 when the server could not be reached. */
    readonly status: number
  ) {
    super(message);
  }
}

export const parseApiResponse = async <T>(response: Response): Promise<T> => {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not our API: an error page or a proxy.
  }
  if (response.ok && typeof body === "object" && body !== null) return body as T;

  const message = (body as { message?: unknown } | null)?.message;
  throw new ApiError(
    typeof message === "string" ? message : "The game server is not responding. Please try again.",
    response.status
  );
};

export const postJson = async <T>(
  path: string,
  body: Record<string, unknown>,
  token?: string
): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(getApiUrl(path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("Can't reach the game server. Check your connection.", 0);
  }
  return parseApiResponse<T>(response);
};
