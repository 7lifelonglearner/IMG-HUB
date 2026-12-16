import { useEffect, useRef, useState } from 'preact/hooks';
import { addFiles } from '../drafts';
import { plural } from '../lib/text';
import { Icon } from '../ui/Icon';
import { pick } from '../ui/capture';

/** Mode rafale : caméra dans l'appli, pour enchaîner les photos sans quitter l'écran. */
export function Camera({ onClose }: { onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [front, setFront] = useState(false);
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(0);

  useEffect(() => box.current!.showModal(), []);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let alive = true;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: front ? 'user' : 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } },
      });
      if (!alive) return stream.getTracks().forEach((t) => t.stop());
      // Safari coupe parfois le flux sans prévenir
      stream.getVideoTracks()[0].addEventListener('ended', () => alive && setProblem('La caméra s’est arrêtée. Ferme et rouvre la rafale.'));
      video.current!.srcObject = stream;
      await video.current!.play().catch(() => {});
      setProblem(null);
    })().catch((e: DOMException) => {
      if (!alive) return;
      setProblem(
        e.name === 'NotAllowedError' ? 'La caméra est bloquée pour IMG-HUB. Autorise-la dans les réglages du navigateur, ou utilise l’appareil photo du téléphone.'
          : e.name === 'NotFoundError' ? 'Aucune caméra trouvée sur cet appareil.'
            : e.name === 'NotReadableError' ? 'La caméra est déjà utilisée par une autre appli.'
              : 'La rafale ne marche pas sur ce navigateur. Utilise l’appareil photo du téléphone.');
    });
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [front]);

  const shoot = () => {
    const v = video.current!;
    if (!v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    setFlash((f) => f + 1);
    setCount((n) => n + 1);
    c.toBlob((b) => b && void addFiles([new File([b], 'rafale.jpg', { type: 'image/jpeg' })], false), 'image/jpeg', 0.92);
  };

  return (
    <dialog ref={box} class="full camera" aria-label="Rafale" onClose={onClose}>
      <video ref={video} playsInline muted aria-label="Image de la caméra" />
      {flash > 0 && <span key={flash} class="flash" />}
      {problem && (
        <div class="camera-problem" role="alert">
          <p>{problem}</p>
          <button type="button" class="btn" onClick={() => { box.current!.close(); pick('camera'); }}>Ouvrir l’appareil photo</button>
        </div>
      )}
      <div class="camera-bar">
        <button type="button" class="text-btn" onClick={() => box.current!.close()}>{count ? `Terminer (${plural(count, 'photo')})` : 'Fermer'}</button>
        <button type="button" class="shutter" aria-label="Prendre la photo" disabled={!!problem} onClick={shoot} />
        <button type="button" class="icon-btn" aria-label="Changer de caméra" onClick={() => setFront(!front)}><Icon name="flip" /></button>
      </div>
    </dialog>
  );
}
