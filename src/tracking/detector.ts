// The module worker and the separate timing fixture use the same local assets.
import {
  FilesetResolver,
  HandLandmarker,
  type WasmFileset,
} from "@mediapipe/tasks-vision";
export async function loadDetector(fileset?: WasmFileset) {
  const root = new URL(`${import.meta.env.BASE_URL}mediapipe`, location.origin)
    .href;
  const files = fileset ?? (await FilesetResolver.forVisionTasks(root, true));
  return HandLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: `${root}/hand_landmarker.task`,
      delegate: "CPU",
    },
    runningMode: "VIDEO",
    numHands: 2,
  });
}
