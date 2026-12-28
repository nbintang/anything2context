export async function downloadResource(
  url: string,
  options: RequestInit,
  filename: string,
) {
  const response = await fetch(url, options);
  if (!response.ok) {
    if (response.status === 401)
      window.dispatchEvent(new Event("anything2context:auth-required"));
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Download failed.");
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return response.headers;
}

export { downloadResource as downloadResourceZip };
