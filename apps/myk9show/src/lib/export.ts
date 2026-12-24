// Export utilities. CSV is written by `utils/csvEscape.ts`, the one guarded writer.

// Convert data to JSON format
export function convertToJSON<T>(data: T[], formatted = true): string {
  return JSON.stringify(data, null, formatted ? 2 : 0);
}

// Download file utility
export function downloadFile(content: string, filename: string, contentType = 'text/plain'): void {
  const blob = new Blob([content], { type: contentType });
  const url = window.URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();

  // Cleanup
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

// Export to JSON and download
export function exportToJSON<T>(data: T[], filename: string, formatted = true): void {
  const json = convertToJSON(data, formatted);
  const fullFilename = filename.endsWith('.json') ? filename : `${filename}.json`;
  downloadFile(json, fullFilename, 'application/json');
}
