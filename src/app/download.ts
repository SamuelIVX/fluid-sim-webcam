// Explicit local JSON downloads share the file-size guard and URL lifetime.
import { checkFileSize } from "../record/limits";
export function download(json: string, name: string) {
  const link = document.createElement("a");
  const blob = new Blob([json], { type: "application/json" });
  checkFileSize(blob.size);
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
