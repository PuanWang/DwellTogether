import { useRef } from "react";

// Keep the same ID while retrying an unconfirmed submission. Editing its
// contents or starting another submission must create a different operation.
export function useSubmission() {
  const attempt = useRef(null);
  return async (api, url, body) => {
    const content = JSON.stringify([url, body]);
    if (attempt.current?.content !== content)
      attempt.current = { content, id: crypto.randomUUID() };
    const pending = attempt.current;
    const result = await api(url, "POST", { ...body, client_id: pending.id });
    if (attempt.current === pending) attempt.current = null;
    return result;
  };
}
