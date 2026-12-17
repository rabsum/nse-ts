/**
 * The injectable fetch surface used by the SDK. It matches the global
 * `fetch` signature so callers can pass the platform implementation,
 * a test double or an instrumented wrapper.
 */
export type FetchLike = typeof fetch;
