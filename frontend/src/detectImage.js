export async function detectImage(image, signal) {
  const response = await fetch('/api/detect', {
    method: 'POST', headers: { 'Content-Type': image.type }, body: image, signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.detail || 'Detection failed. Check that the backend is running.');
  }
  if (!data?.annotated_image || !Array.isArray(data.cards) || !Array.isArray(data.clusters)) {
    throw new Error('The backend returned an unexpected response.');
  }
  return data;
}
