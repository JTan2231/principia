import { mount } from "./mount";
import type { Roster } from "./types";

if (location.hash) {
  sessionStorage.setItem("principia", location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
}
async function post<T>(path: string, request: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + sessionStorage.getItem("principia"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error("Open the full URL from the Principia terminal.");
  const result = (await response.json()) as { value: T; error?: string };
  if (result.error) throw new Error(result.error);
  return result.value;
}
mount(document.querySelector("#root")!, {
  devices: (action) => post<Roster>("/devices", action),
  remote: (call) => post("/remote", call),
});
