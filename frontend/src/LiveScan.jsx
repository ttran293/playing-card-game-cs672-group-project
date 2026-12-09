import React, { useEffect, useState } from 'react';
import { detectImage } from './detectImage.js';

export default function LiveScan({ video, onPrediction }) {
  const [last, setLast] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const canvas = document.createElement('canvas');
    let timer;

    async function scan() {
      if (signal.aborted) return;
      const source = video.current;
      if (!source?.videoWidth || source.readyState < 2) {
        timer = setTimeout(scan, 200);
        return;
      }
      try {
        canvas.width = source.videoWidth;
        canvas.height = source.videoHeight;
        canvas.getContext('2d').drawImage(source, 0, 0);
        const capturedAt = new Date();
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
        if (signal.aborted) return;
        if (!blob) throw new Error('Could not capture the camera frame.');
        const result = await detectImage(blob, signal);
        if (signal.aborted) return;
        setLast(result);
        onPrediction(result, capturedAt);
        // Sample the current camera frame only after the previous scan finishes.
        timer = setTimeout(scan, 0);
      } catch (err) {
        if (!signal.aborted) setError(err.message);
      }
    }
    scan();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [video, onPrediction]);

  return <section className="last-scan">
    <h2>Last scan</h2>
    <div className="preview">{last
      ? last.saved_frame_url
        ? <a href={last.saved_frame_url} target="_blank" rel="noopener" aria-label="Open last detected frame">
            <img src={last.annotated_image} alt="Scanned table with card labels and hand groups" />
          </a>
        : <img src={last.annotated_image} alt="Scanned table" />
      : !error && <p>Waiting for the first result…</p>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
