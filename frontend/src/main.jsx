import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LiveScan from './LiveScan.jsx';
import { detectImage } from './detectImage.js';
import './styles.css';

const MAX_BYTES = 20 * 1024 * 1024;
const CAMERA_SIZES = { '720p': [1280, 720], '1080p': [1920, 1080], '4K': [3840, 2160] };

function preferredSize(preset) {
  const [width, height] = CAMERA_SIZES[preset];
  return { width: { ideal: width }, height: { ideal: height } };
}

function App() {
  const [history, setHistory] = useState([]);
  const historyView = useRef(null);
  const followLatest = useRef(true);
  const recordPrediction = useCallback((result, time) => {
    const row = { time: time.toLocaleTimeString(), game: result.game, count: result.cards.length, frameUrl: result.saved_frame_url,
      resolution: `${result.source_width} × ${result.source_height}`,
      hands: result.clusters.map(c => `Hand ${c.id}: ${c.cards.join(', ')}`), seconds: result.elapsed_seconds };
    setHistory(previous => [...previous, row]);
  }, []);
  useLayoutEffect(() => {
    const view = historyView.current;
    if (view && followLatest.current) view.scrollTop = view.scrollHeight;
  }, [history]);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  const [live, setLive] = useState(false);
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState('');
  const [preset, setPreset] = useState('1080p');
  const [openingCamera, setOpeningCamera] = useState(false);
  const [ready, setReady] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [dragging, setDragging] = useState(false);
  const video = useRef(null);
  const stream = useRef(null);
  const cameraRequest = useRef(0);
  const upload = useRef(null);

  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (camera && video.current && stream.current) {
      video.current.srcObject = stream.current;
      video.current.play().catch(() => setError('Could not start camera preview. Please try again.'));
    }
  }, [camera]);

  useEffect(() => () => {
    cameraRequest.current += 1;
    stream.current?.getTracks().forEach(track => track.stop());
  }, []);

  function stopCamera() {
    cameraRequest.current += 1;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    setCamera(false);
    setLive(false);
    setOpeningCamera(false);
    setReady(false);
  }

  function chooseFile(next) {
    if (!next) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type)) {
      setError('Choose a JPEG, PNG, or WebP image.'); return;
    }
    if (next.size > MAX_BYTES) { setError('Choose an image smaller than 20 MB.'); return; }
    stopCamera();
    setFile(next);
    setResult(null);
    setShowOriginal(false);
    setError('');
  }

  async function openCamera(selected = deviceId) {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access needs localhost or HTTPS and a supported browser. You can upload a photo instead.'); return;
    }
    const requestId = ++cameraRequest.current;
    setOpeningCamera(true);
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: {
        ...(selected ? { deviceId: { exact: selected } } : { facingMode: { ideal: 'environment' } }),
        ...preferredSize(preset),
      }, audio: false });
      if (cameraRequest.current !== requestId) { next.getTracks().forEach(track => track.stop()); return; }
      stream.current = next;
      setCamera(true);
      setReady(false);
      setDeviceId(next.getVideoTracks()[0].getSettings().deviceId || '');
      navigator.mediaDevices.enumerateDevices().then(list => {
        if (cameraRequest.current === requestId) setDevices(list.filter(d => d.kind === 'videoinput'));
      }).catch(() => {});
    } catch (err) {
      if (cameraRequest.current === requestId) setError(err.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in your browser or upload a photo.'
        : 'Could not open a camera. Check that one is connected and available.');
    } finally {
      if (cameraRequest.current === requestId) setOpeningCamera(false);
    }
  }

  function capture() {
    const element = video.current;
    if (!element?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d').drawImage(element, 0, 0);
    canvas.toBlob(blob => {
      if (blob) chooseFile(new File([blob], 'camera-photo.jpg', { type: 'image/jpeg' }));
      else setError('Could not capture the photo. Please try again.');
    }, 'image/jpeg', 0.95);
  }

  async function changeResolution(next) {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints(preferredSize(next));
      if (stream.current?.getVideoTracks()[0] === track) setPreset(next);
    } catch {
      if (stream.current?.getVideoTracks()[0] === track) setError('Could not change camera resolution.');
    }
  }

  async function detect() {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    setShowOriginal(false);
    try {
      const submittedAt = new Date();
      const prediction = await detectImage(file);
      setResult(prediction);
      recordPrediction(prediction, submittedAt);
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'Cannot reach the backend. Check that FastAPI is running on port 8000.' : err.message);
    } finally { setBusy(false); }
  }

  return (
    <main className={live ? 'live-mode' : ''}>
      <header className="page-header">
        <h1>Card detection</h1>
        <input ref={upload} type="file" accept="image/jpeg,image/png,image/webp" hidden
          onChange={event => { chooseFile(event.target.files[0]); event.target.value = ''; }} />
        <button disabled={busy || openingCamera} onClick={() => upload.current.click()}>Upload image</button>
      </header>
      <div className="controls">
        {!camera && !openingCamera && <button disabled={busy} onClick={() => openCamera()}>Open camera</button>}
        {openingCamera && <button onClick={stopCamera}>Cancel camera request</button>}
        {camera && <>
          <div className="camera-settings">
          {devices.length > 0 && <label>Camera<select value={deviceId} onChange={event => {
            stopCamera(); openCamera(event.target.value);
          }}>{devices.map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${i + 1}`}</option>)}</select></label>}
          <label>Preferred resolution <select value={preset} onChange={event => changeResolution(event.target.value)}>
            {Object.keys(CAMERA_SIZES).map(size => <option key={size}>{size}</option>)}
          </select></label>
          </div>
          <div className="camera-actions">
          {!live && <button disabled={!ready} onClick={capture}>Take photo</button>}
          <button disabled={!ready} onClick={() => setLive(!live)}>{live ? 'Stop live scanning' : 'Start live scanning'}</button>
          <button onClick={stopCamera}>Close camera</button>
          </div>
        </>}
        {!camera && <button disabled={!file || busy || openingCamera} onClick={detect}>
          {busy ? 'Detecting…' : 'Detect'}
        </button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {busy && <p role="status">Detecting cards. The first run may take a few minutes.</p>}
      <div className={live ? 'live-grid' : ''}><div>
      {live && <h2>Live table</h2>}
      <div className={`preview ${dragging ? 'dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); if (!busy && !camera) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); if (!busy && !camera) chooseFile(event.dataTransfer.files[0]); }}>
        {camera ? (
          <video ref={video} autoPlay muted playsInline onLoadedData={() => setReady(true)} aria-label="Live camera preview" />
        ) : preview ? (
          <img src={result && !showOriginal ? result.annotated_image : preview}
            alt={result && !showOriginal ? 'Card detection result' : 'Selected image'}
            onError={() => setError('Could not display this image. Choose another photo.')} />
        ) : <p>Upload an image or take a photo.</p>}
      </div>
      </div>{live && <LiveScan video={video} onPrediction={recordPrediction} />}</div>
      {file && !camera && <p className="filename">{file.name}</p>}
      {result && !camera && <section aria-label="Detection results">
        <button onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? 'Show detections' : 'Show original'}</button>
        <p>Game: {result.game} · Cards: {result.cards.length} · Clusters: {result.clusters.length} · Raw detections: {result.raw_count} · {result.elapsed_seconds}s</p>
        {result.clusters.map(cluster => <p key={cluster.id}>Cluster {cluster.id}: {cluster.cards.join(', ')}</p>)}
      </section>}
      {(live || history.length > 0) && <section aria-labelledby="history-heading">
        <h2 id="history-heading">Prediction history</h2>
        <div className="history-view" ref={historyView} tabIndex={0} onScroll={event => {
          const view = event.currentTarget;
          followLatest.current = view.scrollHeight - view.clientHeight - view.scrollTop < 4;
        }}>
          <table aria-labelledby="history-heading"><thead><tr>
            {['Scan', 'Time', 'Captured resolution', 'Game', 'Cards', 'Hands', 'Analysis time', 'Frame'].map(label => <th scope="col" key={label}>{label}</th>)}
          </tr></thead><tbody>
            {history.map((row, i) => <tr key={i}>
              <td>{i + 1}</td><td>{row.time}</td><td>{row.resolution || '—'}</td><td>{row.game}</td><td>{row.count}</td>
              <td>{row.hands.length ? row.hands.map(hand => <div key={hand}>{hand}</div>) : '—'}</td><td>{row.seconds} s</td>
              <td>{row.frameUrl ? <a href={row.frameUrl} target="_blank" rel="noopener">Open image</a> : '—'}</td>
            </tr>)}
            {!history.length && <tr><td colSpan={8}>Waiting for the first prediction…</td></tr>}
          </tbody></table>
        </div>
      </section>}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
