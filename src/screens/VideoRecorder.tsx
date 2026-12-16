import { useEffect, useRef, useState } from 'preact/hooks';
import { addVideo } from '../drafts';
import { messageOf } from '../lib/errors';
import { awake, clock, recorderMime, VIDEO } from '../lib/video';
import { toast } from '../store';
import { Icon } from '../ui/Icon';
import { pick } from '../ui/capture';

/**
 * Vidéo filmée dans l'appli : taille maîtrisée (720p, environ 6,5 Mo par minute),
 * arrêt automatique à 3 minutes. Si la caméra du navigateur ne marche pas,
 * on passe par celle du téléphone, et la vidéo sera allégée si besoin.
 */
export function VideoRecorder({ onClose }: { onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [front, setFront] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const mime = recorderMime();

  useEffect(() => box.current!.showModal(), []);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia || !mime) throw new DOMException('', 'NotSupportedError');
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true },
        video: { facingMode: { ideal: front ? 'user' : 'environment' }, width: { ideal: VIDEO.width }, height: { ideal: VIDEO.height }, frameRate: { ideal: 30, max: 30 } },
      });
      if (!alive) return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      s.getVideoTracks()[0].addEventListener('ended', () => alive && setProblem('La caméra s’est arrêtée. Ferme et rouvre la vidéo.'));
      video.current!.srcObject = s;
      await video.current!.play().catch(() => {});
      setProblem(null);
    })().catch((e: DOMException) => {
      if (!alive) return;
      setProblem(
        e.name === 'NotAllowedError' ? 'La caméra ou le micro est bloqué pour IMG-HUB. Autorise-les dans les réglages du navigateur, ou filme avec l’appareil du téléphone.'
          : e.name === 'NotFoundError' ? 'Aucune caméra trouvée sur cet appareil.'
            : e.name === 'NotReadableError' ? 'La caméra est déjà utilisée par une autre appli.'
              : 'Ce navigateur ne sait pas filmer dans l’appli. Filme avec l’appareil du téléphone.');
    });
    return () => {
      alive = false;
      if (rec.current?.state === 'recording') rec.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [front]);

  const start = async () => {
    const s = stream.current;
    if (!s || !mime) return;
    const r = new MediaRecorder(s, { mimeType: mime, videoBitsPerSecond: VIDEO.videoBps, audioBitsPerSecond: VIDEO.audioBps });
    const chunks: Blob[] = [];
    let bytes = 0;
    const began = performance.now();
    const release = await awake();
    const tick = setInterval(() => {
      const t = (performance.now() - began) / 1000;
      setSeconds(t);
      if (t >= VIDEO.maxSeconds && r.state === 'recording') r.stop();
    }, 250);
    r.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      bytes += e.data.size;
      if (bytes > VIDEO.stopBytes && r.state === 'recording') r.stop(); // débit plus fort que prévu : on coupe avant la limite du serveur
    };
    r.onstop = () => {
      clearInterval(tick);
      release();
      const duration = Math.min(VIDEO.maxSeconds, (performance.now() - began) / 1000);
      setSeconds(null);
      setSaving(true);
      addVideo(new Blob(chunks, { type: mime }), duration)
        .then(() => box.current?.close(), (e) => toast(messageOf(e)))
        .finally(() => setSaving(false));
    };
    rec.current = r;
    r.start(1000);
    setSeconds(0);
  };
  const stop = () => rec.current?.state === 'recording' && rec.current.stop();
  const recording = seconds !== null;

  return (
    <dialog ref={box} class="full camera" aria-label="Vidéo" onClose={onClose} onCancel={(e) => recording && e.preventDefault()}>
      <video ref={video} playsInline muted aria-label="Image de la caméra" />
      {recording && <p class="rec-time" role="timer"><span class="rec-dot" />{clock(seconds)} / {clock(VIDEO.maxSeconds)}</p>}
      {problem && (
        <div class="camera-problem" role="alert">
          <p>{problem}</p>
          <button type="button" class="btn" onClick={() => { box.current!.close(); pick('video'); }}>Ouvrir l’appareil du téléphone</button>
        </div>
      )}
      <div class="camera-bar">
        <button type="button" class="text-btn" disabled={recording || saving} onClick={() => box.current!.close()}>{saving ? 'Préparation…' : 'Fermer'}</button>
        <button type="button" class={recording ? 'shutter rec on' : 'shutter rec'} aria-label={recording ? 'Arrêter la vidéo' : 'Commencer la vidéo'}
          disabled={!!problem || saving} onClick={() => (recording ? stop() : void start())} />
        <button type="button" class="icon-btn" aria-label="Changer de caméra" disabled={recording} onClick={() => setFront(!front)}><Icon name="flip" /></button>
      </div>
    </dialog>
  );
}
