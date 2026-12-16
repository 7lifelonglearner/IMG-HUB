import { useEffect, useRef, useState } from 'preact/hooks';
import type { Size } from '../backend/types';
import { backend, classId } from '../store';
import { getUrl, retryTick } from '../lib/photos';
import { pendingBlobs } from '../lib/outbox';
import { Icon } from './Icon';

const seen = new WeakMap<Element, () => void>();
const watcher = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) {
      seen.get(e.target)?.();
      watcher.unobserve(e.target);
    }
  }
}, { rootMargin: '400px' });

/** Image d'une photo publiée. Ne se charge qu'en approchant de l'écran. */
export function Picture({ id, size = 'thumb', alt }: { id: string; size?: Size; alt: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(size === 'full');
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const tick = retryTick.value;

  useEffect(() => {
    if (near) return;
    const el = ref.current!;
    seen.set(el, () => setNear(true));
    watcher.observe(el);
    return () => watcher.unobserve(el);
  }, [near]);

  useEffect(() => {
    if (!near || (url && !failed)) return;
    let alive = true;
    const r = getUrl(backend, classId.value!, id, size);
    if (typeof r === 'string') {
      setUrl(r);
      setFailed(false);
    } else {
      r.then((u) => alive && (setUrl(u), setFailed(false)), () => alive && setFailed(true));
    }
    return () => { alive = false; };
  }, [near, id, size, tick]);

  return (
    <span ref={ref} class="pic">
      {url ? <img src={url} alt={alt} decoding="async" draggable={false} />
        : failed ? <span class="pic-off" role="img" aria-label={`${alt} (pas encore téléchargée)`}><Icon name="offline" /></span> : null}
    </span>
  );
}

/** Photo encore sur le téléphone, en attente d'envoi. */
export function PendingPicture({ id, alt }: { id: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let alive = true;
    void pendingBlobs(id).then((b) => {
      if (b && alive) setUrl((u = URL.createObjectURL(new Blob([b.thumb], { type: 'image/jpeg' }))));
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  return <span class="pic">{url && <img src={url} alt={alt} draggable={false} />}</span>;
}
